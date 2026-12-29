import { describe, expect, it } from "vitest";
import type { ReviewRecord, ReviewsRepository } from "../../src/data/reviews-repo.js";
import type { SuggestionDetail, SuggestionsRepository } from "../../src/data/suggestions-repo.js";
import { createReviewService } from "../../src/services/review-service.js";

function makeDetail(decision: "accepted" | "rejected"): SuggestionDetail {
  return {
    id: "sug-1",
    tenantId: "default",
    runId: "run-1",
    postId: "post-1",
    imageId: "img-1",
    rankOrder: 1,
    similarity: 0.92,
    confidence: 0.94,
    finalScore: 0.926,
    decision,
    reasons: decision === "accepted" ? [] : [{ code: "SUBJECT_MISMATCH", message: "mismatch" }],
    createdAt: new Date(),
    imageFileName: "red-fox-01.jpg",
    imageSubject: "red fox",
    imageCategory: "animals",
    imageCaption: "A red fox in snow.",
    imageAttributes: ["orange fur"],
    imageStatus: "tagged",
    imageFlagReason: null,
    postTitle: "Red fox",
    postSlug: "red-fox",
    postCategory: "animals",
    thresholds: {
      minSimilarity: 0.55,
      minImageConfidence: 0.7,
      topK: 10,
      embeddingModel: "fake-embed",
      embeddingDimensions: 768
    },
    review: null
  };
}

describe("review service", () => {
  function setup(decision: "accepted" | "rejected") {
    const store = new Map<string, ReviewRecord>();
    const detail = makeDetail(decision);
    const suggestionsRepo: SuggestionsRepository = {
      createMatchRunWithSuggestions: async () => {
        throw new Error("unused");
      },
      list: async () => [detail],
      listRecentForImage: async () => [],
      getDetail: async (t, id) => (t === "default" && id === "sug-1" ? detail : null)
    };
    const reviewsRepo: ReviewsRepository = {
      insertIfAbsent: async (input) => {
        const existing = store.get(input.suggestionId);
        if (existing) return { review: existing, created: false };
        const rec: ReviewRecord = {
          ...input,
          createdAt: new Date(),
          updatedAt: new Date()
        };
        store.set(input.suggestionId, rec);
        return { review: rec, created: true };
      }
    };
    return createReviewService({ suggestionsRepo, reviewsRepo });
  }

  it("creates review (201), replays idempotently (200), and rejects conflicting action (409)", async () => {
    const service = setup("accepted");
    const first = await service.reviewSuggestion("default", "sug-1", {
      action: "approve",
      reviewer: "alice",
      note: "Looks great"
    });
    expect(first.statusCode).toBe(201);

    const replay = await service.reviewSuggestion("default", "sug-1", {
      action: "approve",
      reviewer: "alice",
      note: "Looks great"
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.body.idempotentReplay).toBe(true);

    await expect(
      service.reviewSuggestion("default", "sug-1", { action: "reject", reviewer: "bob" })
    ).rejects.toMatchObject({ status: 409, code: "REVIEW_CONFLICT" });
  });

  it("refuses review on guard-rejected suggestions with 409 SUGGESTION_NOT_ELIGIBLE", async () => {
    const service = setup("rejected");
    await expect(
      service.reviewSuggestion("default", "sug-1", { action: "approve", reviewer: "alice" })
    ).rejects.toMatchObject({ status: 409, code: "SUGGESTION_NOT_ELIGIBLE" });
  });
});
