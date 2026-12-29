import request from "supertest";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import type { CostsRepository } from "../../src/data/costs-repo.js";
import { createCostsRouter } from "../../src/http/routes/costs.js";
import { createLogger } from "../../src/logger.js";

describe("GET /api/costs", () => {
  const config = loadConfig({
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/image_relevance",
    AI_PROVIDER: "fake"
  });
  const logger = createLogger("error", new Writable({ write(_c, _e, cb) { cb(); } }));

  const costsRepo: CostsRepository = {
    recordCall: async () => {
      throw new Error("unused");
    },
    getSpentTodayUsd: async () => 0.12,
    getRunSpentUsd: async () => 0.05,
    getSummary: async (_tenantId, batchRunId) => ({
      totalEstimatedUsd: batchRunId ? 0.05 : 0.12,
      totalBilledUsd: 0,
      calls: batchRunId ? 4 : 10,
      byModel: [{ model: "fake-vision", calls: 5, estimatedUsd: 0.1, billedUsd: 0 }],
      byOperation: [{ operation: "vision", calls: 5, estimatedUsd: 0.1, billedUsd: 0 }],
      byDay: [{ day: "2026-12-29", calls: 10, estimatedUsd: 0.12, billedUsd: 0 }]
    }),
    listRecentForTarget: async () => []
  };

  const app = createApp({
    config,
    logger,
    checkDb: async () => true,
    routers: [{ path: "/api/costs", router: createCostsRouter({ costsRepo, dailyBudgetUsd: 1.0 }) }]
  });

  it("returns cost breakdown and remaining budget", async () => {
    const res = await request(app).get("/api/costs");
    expect(res.status).toBe(200);
    expect(res.body.totalEstimatedUsd).toBe(0.12);
    expect(res.body.totalBilledUsd).toBe(0);
    expect(res.body.budget).toEqual({
      dailyBudgetUsd: 1.0,
      spentTodayUsd: 0.12,
      remainingUsd: 0.88
    });
  });

  it("rejects non-UUID batchRunId with 400", async () => {
    const res = await request(app).get("/api/costs?batchRunId=not-a-uuid");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
