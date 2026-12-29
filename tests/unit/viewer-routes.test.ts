import request from "supertest";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import { createLogger } from "../../src/logger.js";

describe("internal viewer and static corpus routes", () => {
  const config = loadConfig({
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/image_relevance",
    AI_PROVIDER: "fake"
  });
  const logger = createLogger("error", new Writable({ write(_c, _e, cb) { cb(); } }));
  const app = createApp({ config, logger, checkDb: async () => true });

  it("serves public/index.html at GET /", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.text).toContain("AI Image Understanding");
  });

  it("serves corpus images read-only at /corpus/images/:file", async () => {
    const res = await request(app).get("/corpus/images/red-fox-01.jpg");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("image/jpeg");
  });

  it("still returns JSON 404 for unknown API paths", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});
