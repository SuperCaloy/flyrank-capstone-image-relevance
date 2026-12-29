import { describe, expect, it, vi } from "vitest";
import { FakeAiProvider } from "../../src/ai/fake-provider.js";
import type { CostsRepository, RecordAiCallInput } from "../../src/data/costs-repo.js";
import type { EmbeddingRecord, EmbeddingsRepository } from "../../src/data/embeddings-repo.js";
import type { ImagesRepository, ImageWithMetadata } from "../../src/data/images-repo.js";
import type { PostRecord, PostsRepository } from "../../src/data/posts-repo.js";
import { loadPricing } from "../../src/domain/cost.js";
import type { JobItem } from "../../src/jobs/queue.js";
import { createEmbeddingService } from "../../src/services/embedding-service.js";

describe("embedding service", () => {
  const pricing = loadPricing();

  function setup(maxEmbedChars = 1000) {
    const calls: RecordAiCallInput[] = [];
    const postEmbeddings = new Map<string, EmbeddingRecord>();
    const imageEmbeddings = new Map<string, EmbeddingRecord>();

    const post: PostRecord = {
      id: "post-1",
      tenantId: "default",
      slug: "fox-post",
      title: "Red fox",
      body: "a".repeat(2500),
      category: "animals",
      createdAt: new Date(),
      updatedAt: new Date()
    };

    const image: ImageWithMetadata = {
      id: "img-1",
      tenantId: "default",
      fileName: "red-fox-01.jpg",
      relativePath: "corpus/images/red-fox-01.jpg",
      sha256: "a".repeat(64),
      source: "unsplash",
      sourceUrl: "https://unsplash.com/photos/1",
      photographer: "Test",
      license: "Unsplash License",
      licenseUrl: "https://unsplash.com/license",
      width: null,
      height: null,
      status: "tagged",
      failureReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      metadata: {
        imageId: "img-1",
        subject: "red fox",
        canonicalSubject: "red_fox",
        category: "animals",
        attributes: ["orange fur", "forest"],
        caption: "A red fox standing in snow.",
        confidence: 0.94,
        flagReason: null,
        model: "fake-vision",
        promptVersion: "v1",
        rawResponse: {}
      },
      hasEmbedding: false
    };

    const postsRepo: PostsRepository = {
      insert: async () => ({ post, inserted: true }),
      getById: async (t, id) => (t === post.tenantId && id === post.id ? post : null),
      getBySlug: async () => post,
      list: async () => [post]
    };

    const imagesRepo: ImagesRepository = {
      insertIfAbsent: async () => ({ image, inserted: true }),
      getById: async (t, id) => (t === image.tenantId && id === image.id ? image : null),
      list: async () => ({ items: [image], total: 1 }),
      selectIdsForBatch: async () => ({ ids: [image.id], missingIds: [] }),
      saveMetadataAndStatus: async () => {},
      markFailed: async () => {}
    };

    const embeddingsRepo: EmbeddingsRepository = {
      upsertImageEmbedding: async (id, rec) => {
        imageEmbeddings.set(id, rec);
      },
      getImageEmbedding: async (_t, id) => imageEmbeddings.get(id) ?? null,
      upsertPostEmbedding: async (id, rec) => {
        postEmbeddings.set(id, rec);
      },
      getPostEmbedding: async (_t, id) => postEmbeddings.get(id) ?? null,
      findNearestTaggedImages: async () => [],
      getCandidateWithSimilarity: async () => null
    };

    const costsRepo: CostsRepository = {
      recordCall: async (input) => {
        calls.push(input);
        return { ...input, id: `c-${calls.length}`, createdAt: new Date() };
      },
      getSpentTodayUsd: async () => 0,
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

    const provider = new FakeAiProvider();
    const service = createEmbeddingService({
      imagesRepo,
      postsRepo,
      embeddingsRepo,
      costsRepo,
      provider,
      pricing,
      embeddingDimensions: 768,
      maxEmbedChars,
      dailyBudgetUsd: 1,
      runBudgetUsd: 0.5
    });

    return { calls, postEmbeddings, imageEmbeddings, provider, service };
  }

  it("truncates post embedding input to MAX_EMBED_CHARS and logs cost", async () => {
    const { calls, postEmbeddings, provider, service } = setup(1000);
    const spy = vi.spyOn(provider, "embed");
    const item: JobItem = {
      id: "j-1",
      batchRunId: "b-1",
      tenantId: "default",
      stage: "embed_post",
      imageId: null,
      postId: "post-1",
      dependsOnItemId: null,
      status: "running",
      attempts: 1,
      maxAttempts: 3,
      runAfter: new Date(),
      lockedBy: "w1",
      lockedAt: new Date(),
      lastError: null
    };

    const outcome = await service.processEmbedPostItem(item);
    expect(outcome).toEqual({ status: "succeeded" });
    expect(spy.mock.calls[0]?.[0].text.length).toBe(1000);
    expect(postEmbeddings.get("post-1")?.vector).toHaveLength(768);
    expect(calls[0]).toMatchObject({ operation: "embedding", targetType: "post", status: "success" });
  });

  it("rejects vectors whose dimension does not match EMBEDDING_DIMENSIONS", async () => {
    const { calls, imageEmbeddings, provider, service } = setup(1000);
    vi.spyOn(provider, "embed").mockResolvedValue({
      provider: "fake",
      model: "fake-embed",
      vector: [0.1, 0.2],
      inputTokens: 10,
      latencyMs: 1
    });
    const item: JobItem = {
      id: "j-2",
      batchRunId: "b-1",
      tenantId: "default",
      stage: "embed_image",
      imageId: "img-1",
      postId: null,
      dependsOnItemId: null,
      status: "running",
      attempts: 1,
      maxAttempts: 3,
      runAfter: new Date(),
      lockedBy: "w1",
      lockedAt: new Date(),
      lastError: null
    };

    const outcome = await service.processEmbedImageItem(item);
    expect(outcome).toEqual({
      status: "failed",
      code: "EMBEDDING_DIMENSION_MISMATCH",
      retryable: false
    });
    expect(imageEmbeddings.size).toBe(0);
    expect(calls[0]?.status).toBe("invalid_output");
  });
});
