import { Router } from "express";
import type { CostsRepository } from "../../data/costs-repo.js";
import { CostsQuerySchema } from "../schemas.js";
import { getTenantId } from "../tenant.js";

export function createCostsRouter(deps: {
  costsRepo: CostsRepository;
  dailyBudgetUsd: number;
}): Router {
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const query = CostsQuerySchema.parse(req.query);
      const tenantId = getTenantId(req);
      const summary = await deps.costsRepo.getSummary(tenantId, query.batchRunId);
      const spentTodayUsd = await deps.costsRepo.getSpentTodayUsd(tenantId);
      const remainingUsd = Math.max(
        0,
        Math.round((deps.dailyBudgetUsd - spentTodayUsd) * 100_000_000) / 100_000_000
      );

      res.status(200).json({
        ...summary,
        budget: {
          dailyBudgetUsd: deps.dailyBudgetUsd,
          spentTodayUsd,
          remainingUsd
        }
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
