import { Router } from "express";
import type { createReviewService } from "../../services/review-service.js";
import { ListSuggestionsQuerySchema, ReviewBodySchema, UuidParamSchema } from "../schemas.js";
import { getTenantId } from "../tenant.js";

export function createSuggestionsRouter(
  reviewService: ReturnType<typeof createReviewService>
): Router {
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const query = ListSuggestionsQuerySchema.parse(req.query);
      const result = await reviewService.listSuggestions(getTenantId(req), query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const { id } = UuidParamSchema.parse(req.params);
      const detail = await reviewService.getSuggestionDetail(getTenantId(req), id);
      res.status(200).json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/review", async (req, res, next) => {
    try {
      const { id } = UuidParamSchema.parse(req.params);
      const body = ReviewBodySchema.parse(req.body);
      const result = await reviewService.reviewSuggestion(getTenantId(req), id, body);
      res.status(result.statusCode).json(result.body);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
