import type { ReviewAction, ReviewsRepository } from "../data/reviews-repo.js";
import type { SuggestionsFilter, SuggestionsRepository } from "../data/suggestions-repo.js";
import { AppError } from "../domain/errors.js";

export interface ReviewServiceDeps {
  suggestionsRepo: SuggestionsRepository;
  reviewsRepo: ReviewsRepository;
}

export function createReviewService(deps: ReviewServiceDeps) {
  async function listSuggestions(tenantId: string, filter: SuggestionsFilter) {
    const items = await deps.suggestionsRepo.list(tenantId, filter);
    return { items };
  }

  async function getSuggestionDetail(tenantId: string, suggestionId: string) {
    const detail = await deps.suggestionsRepo.getDetail(tenantId, suggestionId);
    if (!detail) {
      throw new AppError(404, "SUGGESTION_NOT_FOUND", `Suggestion ${suggestionId} not found`);
    }
    return detail;
  }

  async function reviewSuggestion(
    tenantId: string,
    suggestionId: string,
    input: { action: ReviewAction; reviewer: string; note?: string }
  ) {
    const detail = await deps.suggestionsRepo.getDetail(tenantId, suggestionId);
    if (!detail) {
      throw new AppError(404, "SUGGESTION_NOT_FOUND", `Suggestion ${suggestionId} not found`);
    }

    if (detail.decision !== "accepted") {
      throw new AppError(
        409,
        "SUGGESTION_NOT_ELIGIBLE",
        "Only accepted suggestions can be approved or rejected in review"
      );
    }

    const note = input.note ?? null;
    const { review, created } = await deps.reviewsRepo.insertIfAbsent({
      suggestionId,
      action: input.action,
      reviewer: input.reviewer,
      note
    });

    if (!created && review.action !== input.action) {
      throw new AppError(
        409,
        "REVIEW_CONFLICT",
        `Suggestion ${suggestionId} already has review action "${review.action}"`
      );
    }

    return {
      statusCode: created ? 201 : 200,
      body: {
        review,
        suggestion: {
          ...detail,
          review: {
            action: review.action,
            reviewer: review.reviewer,
            note: review.note,
            updatedAt: review.updatedAt
          }
        },
        ...(created ? {} : { idempotentReplay: true })
      }
    };
  }

  return { listSuggestions, getSuggestionDetail, reviewSuggestion };
}
