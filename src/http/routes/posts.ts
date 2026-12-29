import { Router } from "express";
import type { createPostService } from "../../services/post-service.js";
import {
  CreatePostBodySchema,
  ForcedCheckBodySchema,
  ListPostsQuerySchema,
  UuidParamSchema
} from "../schemas.js";
import { getTenantId } from "../tenant.js";

export interface PostMatchingHandler {
  matchPostImages(tenantId: string, postId: string): Promise<unknown>;
  checkForcedCandidate(tenantId: string, postId: string, imageId: string): Promise<unknown>;
}

export function createPostsRouter(deps: {
  postService: ReturnType<typeof createPostService>;
  matchingService?: PostMatchingHandler;
}): Router {
  const router = Router();

  router.post("/", async (req, res, next) => {
    try {
      const body = CreatePostBodySchema.parse(req.body);
      const result = await deps.postService.createPost(getTenantId(req), body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      const query = ListPostsQuerySchema.parse(req.query);
      const result = await deps.postService.listPosts(getTenantId(req), query.slug);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const { id } = UuidParamSchema.parse(req.params);
      const detail = await deps.postService.getPostDetail(getTenantId(req), id);
      res.status(200).json(detail);
    } catch (err) {
      next(err);
    }
  });

  if (deps.matchingService) {
    const matchingService = deps.matchingService;

    router.get("/:id/images", async (req, res, next) => {
      try {
        const { id } = UuidParamSchema.parse(req.params);
        const result = await matchingService.matchPostImages(getTenantId(req), id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    });

    router.post("/:id/images/check", async (req, res, next) => {
      try {
        const { id } = UuidParamSchema.parse(req.params);
        const body = ForcedCheckBodySchema.parse(req.body);
        const result = await matchingService.checkForcedCandidate(
          getTenantId(req),
          id,
          body.imageId
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    });
  }

  return router;
}
