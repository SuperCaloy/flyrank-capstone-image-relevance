import { Router } from "express";
import type { createBatchService } from "../../services/batch-service.js";
import { BatchEnqueueBodySchema, UuidParamSchema } from "../schemas.js";
import { getTenantId } from "../tenant.js";

export function createBatchesRouter(batchService: ReturnType<typeof createBatchService>): Router {
  const router = Router();

  router.post("/", async (req, res, next) => {
    try {
      const body = BatchEnqueueBodySchema.parse(req.body ?? {});
      const result = await batchService.enqueueImageBatch(getTenantId(req), body.imageIds);
      res.status(result.statusCode).json(result.body);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const { id } = UuidParamSchema.parse(req.params);
      const detail = await batchService.getBatchStatus(getTenantId(req), id);
      res.status(200).json(detail);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
