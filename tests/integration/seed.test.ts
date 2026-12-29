import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { FakeAiProvider } from "../../src/ai/fake-provider.js";
import { loadConfig } from "../../src/config.js";
import { createAppContext } from "../../src/container.js";
import type { EvalPost } from "../../src/domain/eval.js";
import type { CorpusManifest } from "../../scripts/download-corpus.js";
import { runSeed } from "../../scripts/seed.js";
import { createTestDb, resetTestDb } from "../helpers/test-db.js";

describe("runSeed integration", () => {
  let pool: Pool;
  let databaseUrl: string;

  beforeAll(async () => {
    const db = await createTestDb();
    pool = db.pool;
    databaseUrl = db.databaseUrl;
  });

  beforeEach(async () => {
    await resetTestDb(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("seeds idempotently without re-calling AI provider on second run", async () => {
    const config = loadConfig({ DATABASE_URL: databaseUrl, AI_PROVIDER: "fake" });
    const ctx = createAppContext(config, { pool, provider: new FakeAiProvider() });
    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), "corpus/manifest.json"), "utf8")) as CorpusManifest;
    const evalPosts = JSON.parse(readFileSync(resolve(process.cwd(), "eval/posts.json"), "utf8")) as EvalPost[];

    const first = await runSeed(ctx, { manifest, evalPosts });
    expect(first.images.total).toBe(50);
    expect(first.images.failed).toBe(0);
    expect(first.images.flagged).toBeGreaterThanOrEqual(2);
    expect(first.posts.total).toBe(12);
    expect(first.posts.pending).toBe(0);

    const second = await runSeed(ctx, { manifest, evalPosts });
    expect(second.cost.calls).toBe(first.cost.calls);
  });
});
