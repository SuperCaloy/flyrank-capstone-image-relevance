import { AiProviderError, type AiProvider } from "../ai/provider.js";
import type { CostsRepository } from "../data/costs-repo.js";
import type { EmbeddingsRepository } from "../data/embeddings-repo.js";
import type { ImagesRepository } from "../data/images-repo.js";
import type { PostsRepository } from "../data/posts-repo.js";
import { checkBudget, estimateCost, worstCaseCost, type PricingConfig } from "../domain/cost.js";
import type { JobItem } from "../jobs/queue.js";
import type { HandlerOutcome } from "../jobs/worker-loop.js";

export interface EmbeddingServiceDeps {
  imagesRepo: ImagesRepository;
  postsRepo: PostsRepository;
  embeddingsRepo: EmbeddingsRepository;
  costsRepo: CostsRepository;
  provider: AiProvider;
  pricing: PricingConfig;
  embeddingDimensions: number;
  maxEmbedChars: number;
  dailyBudgetUsd: number;
  runBudgetUsd: number;
}

export function createEmbeddingService(deps: EmbeddingServiceDeps) {
  async function embedWithBudget(params: {
    item: JobItem;
    targetType: "image" | "post";
    targetId: string;
    text: string;
  }): Promise<{ ok: true; model: string; vector: number[] } | { ok: false; outcome: HandlerOutcome }> {
    const truncatedText = params.text.slice(0, deps.maxEmbedChars);
    const worstUsd = worstCaseCost(deps.provider.embeddingModel, "embedding", deps.pricing);
    const spentTodayUsd = await deps.costsRepo.getSpentTodayUsd(params.item.tenantId);
    const runSpentUsd = await deps.costsRepo.getRunSpentUsd(params.item.tenantId, params.item.batchRunId);
    const budget = checkBudget({
      estimatedCostUsd: worstUsd,
      spentTodayUsd,
      runSpentUsd,
      dailyBudgetUsd: deps.dailyBudgetUsd,
      runBudgetUsd: deps.runBudgetUsd
    });

    if (!budget.allowed) {
      await deps.costsRepo.recordCall({
        tenantId: params.item.tenantId,
        batchRunId: params.item.batchRunId,
        jobItemId: params.item.id,
        provider: deps.provider.name,
        model: deps.provider.embeddingModel,
        operation: "embedding",
        targetType: params.targetType,
        targetId: params.targetId,
        attempt: params.item.attempts,
        status: "budget_exceeded",
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        billedCostUsd: 0,
        latencyMs: 0,
        errorCode: budget.reason
      });
      return { ok: false, outcome: { status: "failed", code: "BUDGET_EXCEEDED", retryable: false } };
    }

    let result;
    try {
      result = await deps.provider.embed({
        text: truncatedText,
        dimensions: deps.embeddingDimensions
      });
    } catch (err) {
      const providerErr =
        err instanceof AiProviderError
          ? err
          : new AiProviderError("PROVIDER_ERROR", "Embedding provider failed", true);
      await deps.costsRepo.recordCall({
        tenantId: params.item.tenantId,
        batchRunId: params.item.batchRunId,
        jobItemId: params.item.id,
        provider: deps.provider.name,
        model: deps.provider.embeddingModel,
        operation: "embedding",
        targetType: params.targetType,
        targetId: params.targetId,
        attempt: params.item.attempts,
        status: providerErr.code === "RATE_LIMITED" ? "rate_limited" : "error",
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        billedCostUsd: 0,
        latencyMs: null,
        errorCode: providerErr.code
      });
      return {
        ok: false,
        outcome: { status: "failed", code: providerErr.code, retryable: providerErr.retryable }
      };
    }

    const cost = estimateCost(
      {
        model: result.model,
        operation: "embedding",
        inputTokens: result.inputTokens,
        outputTokens: 0
      },
      deps.pricing
    );

    if (result.vector.length !== deps.embeddingDimensions) {
      await deps.costsRepo.recordCall({
        tenantId: params.item.tenantId,
        batchRunId: params.item.batchRunId,
        jobItemId: params.item.id,
        provider: result.provider,
        model: result.model,
        operation: "embedding",
        targetType: params.targetType,
        targetId: params.targetId,
        attempt: params.item.attempts,
        status: "invalid_output",
        inputTokens: result.inputTokens,
        outputTokens: 0,
        estimatedCostUsd: cost.estimatedCostUsd,
        billedCostUsd: cost.billedCostUsd,
        latencyMs: result.latencyMs,
        errorCode: "EMBEDDING_DIMENSION_MISMATCH"
      });
      return {
        ok: false,
        outcome: { status: "failed", code: "EMBEDDING_DIMENSION_MISMATCH", retryable: false }
      };
    }

    await deps.costsRepo.recordCall({
      tenantId: params.item.tenantId,
      batchRunId: params.item.batchRunId,
      jobItemId: params.item.id,
      provider: result.provider,
      model: result.model,
      operation: "embedding",
      targetType: params.targetType,
      targetId: params.targetId,
      attempt: params.item.attempts,
      status: "success",
      inputTokens: result.inputTokens,
      outputTokens: 0,
      estimatedCostUsd: cost.estimatedCostUsd,
      billedCostUsd: cost.billedCostUsd,
      latencyMs: result.latencyMs,
      errorCode: null
    });

    return { ok: true, model: result.model, vector: result.vector };
  }

  async function processEmbedImageItem(item: JobItem): Promise<HandlerOutcome> {
    if (!item.imageId) {
      return { status: "failed", code: "MISSING_IMAGE_ID", retryable: false };
    }
    const image = await deps.imagesRepo.getById(item.tenantId, item.imageId);
    if (!image || !image.metadata) {
      return { status: "failed", code: "IMAGE_NOT_TAGGED", retryable: false };
    }
    if (image.status !== "tagged") {
      return { status: "flagged", reason: image.metadata.flagReason ?? "IMAGE_NOT_TAGGED" };
    }

    const embedText = `${image.metadata.subject}. ${image.metadata.caption}. Attributes: ${image.metadata.attributes.join(", ")}`;
    const res = await embedWithBudget({
      item,
      targetType: "image",
      targetId: image.id,
      text: embedText
    });
    if (!res.ok) {
      return res.outcome;
    }

    await deps.embeddingsRepo.upsertImageEmbedding(image.id, {
      model: res.model,
      dimensions: deps.embeddingDimensions,
      vector: res.vector
    });
    return { status: "succeeded" };
  }

  async function processEmbedPostItem(item: JobItem): Promise<HandlerOutcome> {
    if (!item.postId) {
      return { status: "failed", code: "MISSING_POST_ID", retryable: false };
    }
    const post = await deps.postsRepo.getById(item.tenantId, item.postId);
    if (!post) {
      return { status: "failed", code: "POST_NOT_FOUND", retryable: false };
    }

    const embedText = `${post.title}\n\n${post.body}`;
    const res = await embedWithBudget({
      item,
      targetType: "post",
      targetId: post.id,
      text: embedText
    });
    if (!res.ok) {
      return res.outcome;
    }

    await deps.embeddingsRepo.upsertPostEmbedding(post.id, {
      model: res.model,
      dimensions: deps.embeddingDimensions,
      vector: res.vector
    });
    return { status: "succeeded" };
  }

  return { processEmbedImageItem, processEmbedPostItem };
}
