import { Router } from "express";
import type { CostsRepository } from "../../data/costs-repo.js";
import type { ImagesRepository } from "../../data/images-repo.js";
import { AppError } from "../../domain/errors.js";
import { ListImagesQuerySchema, UuidParamSchema } from "../schemas.js";
import { getTenantId } from "../tenant.js";

export interface ImagesRouterDeps {
  imagesRepo: ImagesRepository;
  costsRepo: CostsRepository;
  getRecentSuggestions?: (tenantId: string, imageId: string) => Promise<unknown[]>;
}

export function createImagesRouter(deps: ImagesRouterDeps): Router {
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const query = ListImagesQuerySchema.parse(req.query);
      const result = await deps.imagesRepo.list(getTenantId(req), query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const { id } = UuidParamSchema.parse(req.params);
      const tenantId = getTenantId(req);
      const image = await deps.imagesRepo.getById(tenantId, id);
      if (!image) {
        throw new AppError(404, "IMAGE_NOT_FOUND", `Image ${id} not found`);
      }
      const recentAiCalls = await deps.costsRepo.listRecentForTarget(tenantId, "image", id, 10);
      const recentSuggestions = deps.getRecentSuggestions
        ? await deps.getRecentSuggestions(tenantId, id)
        : [];
      res.status(200).json({ image, recentAiCalls, recentSuggestions });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
