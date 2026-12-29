import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AiProviderError, type AiProvider } from "../ai/provider.js";
import type { CostsRepository } from "../data/costs-repo.js";
import type { ImagesRepository } from "../data/images-repo.js";
import { checkBudget, estimateCost, worstCaseCost, type PricingConfig } from "../domain/cost.js";
import { parseTagResponse } from "../domain/tag-schema.js";
import type { Taxonomy } from "../domain/taxonomy.js";
import type { JobItem } from "../jobs/queue.js";
import type { HandlerOutcome } from "../jobs/worker-loop.js";

export const PROMPT_VERSION = "v1";

export interface TaggingServiceDeps {
  imagesRepo: ImagesRepository;
  costsRepo: CostsRepository;
  provider: AiProvider;
  taxonomy: Taxonomy;
  pricing: PricingConfig;
  minImageConfidence: number;
  dailyBudgetUsd: number;
  runBudgetUsd: number;
  readImageBytes?: (relativePath: string) => Buffer;
}

function guessMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

export function createTaggingService(deps: TaggingServiceDeps) {
  const readBytes =
    deps.readImageBytes ?? ((relPath: string) => readFileSync(resolve(process.cwd(), relPath)));

  async function processTagImageItem(item: JobItem): Promise<HandlerOutcome> {
    if (!item.imageId) {
      return { status: "failed", code: "MISSING_IMAGE_ID", retryable: false };
    }

    const image = await deps.imagesRepo.getById(item.tenantId, item.imageId);
    if (!image) {
      return { status: "failed", code: "IMAGE_NOT_FOUND", retryable: false };
    }

    if (image.status === "tagged" && image.metadata) {
      return { status: "succeeded" };
    }

    const worstUsd = worstCaseCost(deps.provider.visionModel, "vision", deps.pricing);
    const spentTodayUsd = await deps.costsRepo.getSpentTodayUsd(item.tenantId);
    const runSpentUsd = await deps.costsRepo.getRunSpentUsd(item.tenantId, item.batchRunId);
    const budget = checkBudget({
      estimatedCostUsd: worstUsd,
      spentTodayUsd,
      runSpentUsd,
      dailyBudgetUsd: deps.dailyBudgetUsd,
      runBudgetUsd: deps.runBudgetUsd
    });

    if (!budget.allowed) {
      await deps.costsRepo.recordCall({
        tenantId: item.tenantId,
        batchRunId: item.batchRunId,
        jobItemId: item.id,
        provider: deps.provider.name,
        model: deps.provider.visionModel,
        operation: "vision",
        targetType: "image",
        targetId: image.id,
        attempt: item.attempts,
        status: "budget_exceeded",
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        billedCostUsd: 0,
        latencyMs: 0,
        errorCode: budget.reason
      });
      await deps.imagesRepo.markFailed(image.id, "BUDGET_EXCEEDED");
      return { status: "failed", code: "BUDGET_EXCEEDED", retryable: false };
    }

    let imageBytes: Buffer;
    try {
      imageBytes = readBytes(image.relativePath);
    } catch {
      await deps.imagesRepo.markFailed(image.id, "IMAGE_FILE_MISSING");
      return { status: "failed", code: "IMAGE_FILE_MISSING", retryable: false };
    }

    let result;
    try {
      result = await deps.provider.analyzeImage({
        imageBytes,
        mimeType: guessMimeType(image.fileName),
        fileName: image.fileName
      });
    } catch (err) {
      const providerErr =
        err instanceof AiProviderError
          ? err
          : new AiProviderError("PROVIDER_ERROR", "Vision provider failed", true);
      await deps.costsRepo.recordCall({
        tenantId: item.tenantId,
        batchRunId: item.batchRunId,
        jobItemId: item.id,
        provider: deps.provider.name,
        model: deps.provider.visionModel,
        operation: "vision",
        targetType: "image",
        targetId: image.id,
        attempt: item.attempts,
        status: providerErr.code === "RATE_LIMITED" ? "rate_limited" : "error",
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        billedCostUsd: 0,
        latencyMs: null,
        errorCode: providerErr.code
      });
      if (!providerErr.retryable || item.attempts >= item.maxAttempts) {
        await deps.imagesRepo.markFailed(image.id, providerErr.code);
      }
      return { status: "failed", code: providerErr.code, retryable: providerErr.retryable };
    }

    const cost = estimateCost(
      {
        model: result.model,
        operation: "vision",
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens
      },
      deps.pricing
    );

    const parsed = parseTagResponse(result.rawText, deps.taxonomy, deps.minImageConfidence);
    if (!parsed.ok) {
      await deps.costsRepo.recordCall({
        tenantId: item.tenantId,
        batchRunId: item.batchRunId,
        jobItemId: item.id,
        provider: result.provider,
        model: result.model,
        operation: "vision",
        targetType: "image",
        targetId: image.id,
        attempt: item.attempts,
        status: "invalid_output",
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        estimatedCostUsd: cost.estimatedCostUsd,
        billedCostUsd: cost.billedCostUsd,
        latencyMs: result.latencyMs,
        errorCode: parsed.code
      });
      if (item.attempts >= item.maxAttempts) {
        await deps.imagesRepo.markFailed(image.id, parsed.code);
      }
      return { status: "failed", code: parsed.code, retryable: true };
    }

    await deps.costsRepo.recordCall({
      tenantId: item.tenantId,
      batchRunId: item.batchRunId,
      jobItemId: item.id,
      provider: result.provider,
      model: result.model,
      operation: "vision",
      targetType: "image",
      targetId: image.id,
      attempt: item.attempts,
      status: "success",
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      estimatedCostUsd: cost.estimatedCostUsd,
      billedCostUsd: cost.billedCostUsd,
      latencyMs: result.latencyMs,
      errorCode: null
    });

    await deps.imagesRepo.saveMetadataAndStatus({
      imageId: image.id,
      status: parsed.status,
      metadata: {
        subject: parsed.data.subject,
        canonicalSubject: parsed.canonicalSubject,
        category: parsed.data.category.toLowerCase(),
        attributes: parsed.data.attributes,
        caption: parsed.data.caption,
        confidence: parsed.data.confidence,
        flagReason: parsed.flagReason,
        model: result.model,
        promptVersion: PROMPT_VERSION,
        rawResponse: parsed.data
      }
    });

    if (parsed.status === "flagged") {
      return { status: "flagged", reason: parsed.flagReason ?? "FLAGGED" };
    }
    return { status: "succeeded" };
  }

  return { processTagImageItem };
}
