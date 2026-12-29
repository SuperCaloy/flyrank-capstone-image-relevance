import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import { createLogger } from "../../src/logger.js";
import { Writable } from "node:stream";

function silentLogger() {
  return createLogger(
    "error",
    new Writable({
      write(_chunk, _enc, cb) {
        cb();
      }
    })
  );
}

describe("GET /health", () => {
  const config = loadConfig({
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/image_relevance",
    AI_PROVIDER: "fake"
  });

  it("returns 200 when database is up", async () => {
    const app = createApp({ config, logger: silentLogger(), checkDb: async () => true });
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "up" });
  });

  it("returns 503 when database is down", async () => {
    const app = createApp({ config, logger: silentLogger(), checkDb: async () => false });
    const res = await request(app).get("/health");
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("DB_UNAVAILABLE");
  });

  it("returns 400 on invalid X-Tenant-Id header", async () => {
    const app = createApp({ config, logger: silentLogger(), checkDb: async () => true });
    const res = await request(app).get("/health").set("X-Tenant-Id", "bad tenant!");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_TENANT_ID");
  });
});
