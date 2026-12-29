import { describe, expect, it, vi } from "vitest";
import { FakeAiProvider } from "../../src/ai/fake-provider.js";
import type { CostsRepository, RecordAiCallInput } from "../../src/data/costs-repo.js";
import type { ImagesRepository, ImageWithMetadata } from "../../src/data/images-repo.js";
import { loadPricing } from "../../src/domain/cost.js";
import { loadTaxonomy } from "../../src/domain/taxonomy.js";
import type { JobItem } from "../../src/jobs/queue.js";
import { createTaggingService } from "../../src/services/tagging-service.js";

function makeItem(overrides?: Partial<JobItem>): JobItem {
  return {
    id: "job-1",
    batchRunId: "batch-1",
    tenantId: "default",
    stage: "tag_image",
    imageId: "img-1",
    postId: null,
    dependsOnItemId: null,
    status: "running",
    attempts: 1,
    maxAttempts: 3,
    runAfter: new Date(),
    lockedBy: "w1",
    lockedAt: new Date(),
    lastError: null,
    ...overrides
  };
}

function makeImage(fileName = "red-fox-01.jpg"): ImageWithMetadata {
  return {
    id: "img-1",
    tenantId: "default",
    fileName,
    relativePath: `corpus/images/${fileName}`,
    sha256: "a".repeat(64),
    source: "unsplash",
    sourceUrl: "https://unsplash.com/photos/1",
    photographer: "Test",
    license: "Unsplash License",
    licenseUrl: "https://unsplash.com/license",
    width: null,
    height: null,
    status: "pending",
    failureReason: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    metadata: null,
    hasEmbedding: false
  };
}

function makeMockRepos(initialImage: ImageWithMetadata, spentToday = 0) {
  const calls: RecordAiCallInput[] = [];
  const saved: Array<{ status: string; flagReason: string | null }> = [];
  const failed: string[] = [];

  const imagesRepo: ImagesRepository = {
    insertIfAbsent: async () => ({ image: initialImage, inserted: true }),
    getById: async (tenantId, id) =>
      tenantId === initialImage.tenantId && id === initialImage.id ? initialImage : null,
    list: async () => ({ items: [initialImage], total: 1 }),
    selectIdsForBatch: async () => ({ ids: [initialImage.id], missingIds: [] }),
    saveMetadataAndStatus: async ({ status, metadata }) => {
      saved.push({ status, flagReason: metadata.flagReason });
    },
    markFailed: async (_id, reason) => {
      failed.push(reason);
    }
  };

  const costsRepo: CostsRepository = {
    recordCall: async (input) => {
      calls.push(input);
      return { ...input, id: `call-${calls.length}`, createdAt: new Date() };
    },
    getSpentTodayUsd: async () => spentToday,
    getRunSpentUsd: async () => 0,
    getSummary: async () => ({
      totalEstimatedUsd: 0,
      totalBilledUsd: 0,
      calls: calls.length,
      byModel: [],
      byOperation: [],
      byDay: []
    }),
    listRecentForTarget: async () => []
  };

  return { imagesRepo, costsRepo, calls, saved, failed };
}

describe("tagging service", () => {
  const taxonomy = loadTaxonomy();
  const pricing = loadPricing();

  it("retries INVALID_MODEL_OUTPUT and never stores malformed JSON", async () => {
    const { imagesRepo, costsRepo, calls, saved } = makeMockRepos(makeImage());
    const provider = new FakeAiProvider({
      overrides: { "red-fox-01.jpg": { rawText: "{not valid json" } }
    });
    const service = createTaggingService({
      imagesRepo,
      costsRepo,
      provider,
      taxonomy,
      pricing,
      minImageConfidence: 0.7,
      dailyBudgetUsd: 1,
      runBudgetUsd: 0.5,
      readImageBytes: () => Buffer.from([1, 2, 3])
    });

    const outcome = await service.processTagImageItem(makeItem());
    expect(outcome).toEqual({ status: "failed", code: "INVALID_MODEL_OUTPUT", retryable: true });
    expect(saved).toHaveLength(0);
    expect(calls[0]?.status).toBe("invalid_output");
  });

  it("flags low-confidence images and skips tagging acceptance", async () => {
    const { imagesRepo, costsRepo, calls, saved } = makeMockRepos(makeImage("deer-ambiguous.jpg"));
    const service = createTaggingService({
      imagesRepo,
      costsRepo,
      provider: new FakeAiProvider(),
      taxonomy,
      pricing,
      minImageConfidence: 0.7,
      dailyBudgetUsd: 1,
      runBudgetUsd: 0.5,
      readImageBytes: () => Buffer.from([1, 2, 3])
    });

    const outcome = await service.processTagImageItem(makeItem());
    expect(outcome.status).toBe("flagged");
    expect(saved).toEqual([{ status: "flagged", flagReason: "LOW_CONFIDENCE: 0.48" }]);
    expect(calls[0]?.status).toBe("success");
  });

  it("denies call before invoking provider when daily budget is exceeded", async () => {
    const { imagesRepo, costsRepo, calls, failed } = makeMockRepos(makeImage(), 1.0);
    const provider = new FakeAiProvider();
    const analyzeSpy = vi.spyOn(provider, "analyzeImage");
    const service = createTaggingService({
      imagesRepo,
      costsRepo,
      provider,
      taxonomy,
      pricing,
      minImageConfidence: 0.7,
      dailyBudgetUsd: 1.0,
      runBudgetUsd: 0.5,
      readImageBytes: () => Buffer.from([1, 2, 3])
    });

    const outcome = await service.processTagImageItem(makeItem());
    expect(outcome).toEqual({ status: "failed", code: "BUDGET_EXCEEDED", retryable: false });
    expect(analyzeSpy).not.toHaveBeenCalled();
    expect(calls[0]?.status).toBe("budget_exceeded");
    expect(failed).toEqual(["BUDGET_EXCEEDED"]);
  });
});
