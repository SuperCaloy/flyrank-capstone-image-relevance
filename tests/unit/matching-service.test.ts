import { describe, expect, it } from "vitest";
import type { EmbeddingsRepository, VectorCandidateRow } from "../../src/data/embeddings-repo.js";
import type { ImagesRepository, ImageWithMetadata } from "../../src/data/images-repo.js";
import type { PostRecord, PostsRepository } from "../../src/data/posts-repo.js";
import type { CreateMatchRunInput, SuggestionsRepository } from "../../src/data/suggestions-repo.js";
import { loadTaxonomy } from "../../src/domain/taxonomy.js";
import { createMatchingService } from "../../src/services/matching-service.js";

describe("matching service", () => {
  const taxonomy = loadTaxonomy();

  function setup(params: {
    post: PostRecord;
    candidates: VectorCandidateRow[];
    hasPostEmbedding?: boolean;
  }) {
    const savedRuns: CreateMatchRunInput[] = [];

    const postsRepo: PostsRepository = {
      insert: async () => ({ post: params.post, inserted: true }),
      getById: async (t, id) => (t === params.post.tenantId && id === params.post.id ? params.post : null),
      getBySlug: async () => params.post,
      list: async () => [params.post]
    };

    const imagesRepo: ImagesRepository = {
      insertIfAbsent: async () => {
        throw new Error("unused");
      },
      getById: async (t, id) => {
        const hit = params.candidates.find((c) => c.imageId === id);
        if (!hit || t !== params.post.tenantId) return null;
        return {
          id: hit.imageId,
          tenantId: t,
          fileName: hit.fileName,
          relativePath: hit.relativePath,
          sha256: "a".repeat(64),
          source: "unsplash",
          sourceUrl: "https://unsplash.com/photos/1",
          photographer: "Test",
          license: "Unsplash License",
          licenseUrl: "https://unsplash.com/license",
          width: null,
          height: null,
          status: hit.status as ImageWithMetadata["status"],
          failureReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          metadata: null,
          hasEmbedding: true
        };
      },
      list: async () => ({ items: [], total: 0 }),
      selectIdsForBatch: async () => ({ ids: [], missingIds: [] }),
      saveMetadataAndStatus: async () => {},
      markFailed: async () => {}
    };

    const embeddingsRepo: EmbeddingsRepository = {
      upsertImageEmbedding: async () => {},
      getImageEmbedding: async () => null,
      upsertPostEmbedding: async () => {},
      getPostEmbedding: async () =>
        params.hasPostEmbedding === false ? null : { model: "fake-embed", dimensions: 768, vector: [1] },
      findNearestTaggedImages: async () => params.candidates,
      getCandidateWithSimilarity: async ({ imageId }) =>
        params.candidates.find((c) => c.imageId === imageId) ?? null
    };

    const suggestionsRepo: SuggestionsRepository = {
      createMatchRunWithSuggestions: async (input) => {
        savedRuns.push(input);
        return {
          run: {
            id: `run-${savedRuns.length}`,
            tenantId: input.tenantId,
            postId: input.postId,
            mode: input.mode,
            outcome: input.outcome,
            thresholds: input.thresholds,
            noMatch: input.noMatch,
            createdAt: new Date()
          },
          suggestions: input.suggestions.map((s, idx) => ({
            ...s,
            id: `sug-${idx + 1}`,
            tenantId: input.tenantId,
            runId: `run-${savedRuns.length}`,
            postId: input.postId,
            createdAt: new Date()
          }))
        };
      },
      list: async () => [],
      listRecentForImage: async () => [],
      getDetail: async () => null
    };

    const service = createMatchingService({
      postsRepo,
      imagesRepo,
      embeddingsRepo,
      suggestionsRepo,
      taxonomy,
      embeddingModel: "fake-embed",
      embeddingDimensions: 768,
      minSimilarity: 0.55,
      minImageConfidence: 0.7,
      matchTopK: 10
    });

    return { service, savedRuns };
  }

  const foxPost: PostRecord = {
    id: "post-fox",
    tenantId: "default",
    slug: "vulpes-vulpes",
    title: "The behavior of Vulpes vulpes",
    body: "How red foxes survive in snowy forests.",
    category: "animals",
    createdAt: new Date(),
    updatedAt: new Date()
  };

  const foxCandidate: VectorCandidateRow = {
    imageId: "img-fox",
    fileName: "red-fox-01.jpg",
    relativePath: "corpus/images/red-fox-01.jpg",
    status: "tagged",
    subject: "red fox",
    canonicalSubject: "red_fox",
    category: "animals",
    attributes: ["orange fur", "forest"],
    caption: "A red fox standing in snow.",
    confidence: 0.94,
    similarity: 0.95
  };

  const wolfCandidate: VectorCandidateRow = {
    imageId: "img-wolf",
    fileName: "gray-wolf-01.jpg",
    relativePath: "corpus/images/gray-wolf-01.jpg",
    status: "tagged",
    subject: "gray wolf",
    canonicalSubject: "gray_wolf",
    category: "animals",
    attributes: ["gray fur", "wild"],
    caption: "A gray wolf in the forest.",
    confidence: 0.93,
    similarity: 0.79
  };

  it("matches red fox first and rejects wolf in forced check with explanation", async () => {
    const { service, savedRuns } = setup({
      post: foxPost,
      candidates: [foxCandidate, wolfCandidate]
    });

    const ranked = await service.matchPostImages("default", foxPost.id);
    expect(ranked.outcome).toBe("matched");
    expect(ranked.suggestions).toHaveLength(1);
    expect(ranked.suggestions[0]?.image.fileName).toBe("red-fox-01.jpg");
    expect(ranked.rejectedCount).toBe(1);

    const forced = await service.checkForcedCandidate("default", foxPost.id, wolfCandidate.imageId);
    expect(forced.decision).toBe("rejected");
    expect(forced.accepted).toBe(false);
    expect(forced.message).toContain("Animal category mismatch: expected red fox, detected gray wolf");
    expect(savedRuns[1]?.mode).toBe("forced");
  });

  it("returns no_confident_match with reasons when nothing clears the guard", async () => {
    const { service } = setup({
      post: { ...foxPost, title: "Quarterly finance", body: "Revenue growth metrics", category: "finance" },
      candidates: [{ ...wolfCandidate, similarity: 0.12 }]
    });

    const res = await service.matchPostImages("default", foxPost.id);
    expect(res.outcome).toBe("no_confident_match");
    expect(res.suggestions).toEqual([]);
    expect(res.noMatch?.code).toBe("NO_CONFIDENT_MATCH");
    expect(res.noMatch?.bestCandidate?.reasons.length).toBeGreaterThan(0);
  });

  it("throws 409 POST_NOT_EMBEDDED when post has no embedding", async () => {
    const { service } = setup({ post: foxPost, candidates: [], hasPostEmbedding: false });
    await expect(service.matchPostImages("default", foxPost.id)).rejects.toMatchObject({
      status: 409,
      code: "POST_NOT_EMBEDDED"
    });
  });
});
