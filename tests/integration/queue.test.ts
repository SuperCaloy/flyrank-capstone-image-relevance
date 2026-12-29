import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { PgJobsRepository } from "../../src/data/jobs-repo.js";
import { createTestDb, resetTestDb } from "../helpers/test-db.js";

describe("PgJobsRepository integration", () => {
  let pool: Pool;
  let repo: PgJobsRepository;

  beforeAll(async () => {
    const db = await createTestDb();
    pool = db.pool;
    repo = new PgJobsRepository(pool);
  });

  beforeEach(async () => {
    await resetTestDb(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("deduplicates active image_ingest batch per tenant and skips dependent embed on flag", async () => {
    const img = await pool.query<{ id: string }>(
      `INSERT INTO images (tenant_id, file_name, relative_path, sha256, source, source_url, license, license_url)
       VALUES ('default', 'fox.jpg', 'corpus/images/fox.jpg', repeat('a', 64), 'unsplash', 'https://unsplash.com/photos/1', 'Unsplash License', 'https://unsplash.com/license')
       RETURNING id`
    );
    const imageId = img.rows[0]!.id;

    const first = await repo.enqueueImageIngestBatch("default", [imageId], 3);
    const second = await repo.enqueueImageIngestBatch("default", [imageId], 3);
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.batch.id).toBe(first.batch.id);

    const claims = await Promise.all([repo.claimNextItem("w1"), repo.claimNextItem("w2")]);
    const claimed = claims.filter((c): c is NonNullable<typeof c> => c !== null);
    expect(claimed).toHaveLength(1);
    expect(claimed[0]!.stage).toBe("tag_image");

    await repo.markFlaggedAndSkipDependents(claimed[0]!.id, "LOW_CONFIDENCE: 0.4");
    const detail = await repo.getBatchDetail("default", first.batch.id);
    expect(detail?.status).toBe("completed");
    expect(detail?.counts.flagged).toBe(1);
    expect(detail?.counts.skipped).toBe(1);
  });
});
