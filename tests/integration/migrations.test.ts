import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { runMigrations } from "../../scripts/migrate.js";
import { createTestDb } from "../helpers/test-db.js";

describe("database migrations", () => {
  let pool: Pool;

  beforeAll(async () => {
    const db = await createTestDb();
    pool = db.pool;
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("is idempotent and creates all required tables, tenant seed, and HNSW indexes", async () => {
    const rerun = await runMigrations(pool);
    expect(rerun).toEqual([]);

    const tablesResult = await pool.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
    );
    const tables = new Set(tablesResult.rows.map((r) => r.tablename));
    for (const required of [
      "tenants",
      "images",
      "image_metadata",
      "image_embeddings",
      "posts",
      "post_embeddings",
      "batch_runs",
      "job_items",
      "ai_calls",
      "match_runs",
      "suggestions",
      "reviews",
      "schema_migrations"
    ]) {
      expect(tables.has(required)).toBe(true);
    }

    const defaultTenant = await pool.query(`SELECT id FROM tenants WHERE id = 'default'`);
    expect(defaultTenant.rowCount).toBe(1);

    const indexesResult = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`
    );
    const indexes = new Set(indexesResult.rows.map((r) => r.indexname));
    expect(indexes.has("idx_image_embeddings_hnsw")).toBe(true);
    expect(indexes.has("idx_post_embeddings_hnsw")).toBe(true);
    expect(indexes.has("idx_batch_runs_active_ingest")).toBe(true);
    expect(indexes.has("idx_images_tenant_status")).toBe(true);
  });
});
