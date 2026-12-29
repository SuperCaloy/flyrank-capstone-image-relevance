import type { Pool, PoolClient } from "pg";
import type {
  BatchCounts,
  BatchDetail,
  BatchStatus,
  BatchSummary,
  EnqueueImageIngestResult,
  JobItem,
  JobStatus,
  JobsRepository
} from "../jobs/queue.js";

function mapJobRow(row: Record<string, unknown>): JobItem {
  return {
    id: String(row.id),
    batchRunId: String(row.batch_run_id),
    tenantId: String(row.tenant_id ?? "default"),
    stage: row.stage as JobItem["stage"],
    imageId: row.image_id ? String(row.image_id) : null,
    postId: row.post_id ? String(row.post_id) : null,
    dependsOnItemId: row.depends_on_item_id ? String(row.depends_on_item_id) : null,
    status: row.status as JobStatus,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    runAfter: new Date(row.run_after as string | Date),
    lockedBy: row.locked_by ? String(row.locked_by) : null,
    lockedAt: row.locked_at ? new Date(row.locked_at as string | Date) : null,
    lastError: row.last_error ? String(row.last_error) : null
  };
}

function mapBatchRow(row: Record<string, unknown>, deduplicated = false): BatchSummary {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    kind: row.kind as BatchSummary["kind"],
    status: row.status as BatchStatus,
    total: Number(row.total),
    createdAt: new Date(row.created_at as string | Date),
    startedAt: row.started_at ? new Date(row.started_at as string | Date) : null,
    finishedAt: row.finished_at ? new Date(row.finished_at as string | Date) : null,
    ...(deduplicated ? { deduplicated: true } : {})
  };
}

export class PgJobsRepository implements JobsRepository {
  constructor(private readonly pool: Pool) {}

  async enqueueImageIngestBatch(
    tenantId: string,
    imageIds: string[],
    maxAttempts: number
  ): Promise<EnqueueImageIngestResult> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const active = await client.query(
        `SELECT * FROM batch_runs
         WHERE tenant_id = $1 AND kind = 'image_ingest' AND status IN ('queued', 'running')
         LIMIT 1`,
        [tenantId]
      );
      if (active.rows[0]) {
        await client.query("COMMIT");
        return { batch: mapBatchRow(active.rows[0], true), created: false };
      }

      const uniqueImageIds = [...new Set(imageIds)];
      const total = uniqueImageIds.length * 2;
      const inserted = await client.query(
        `INSERT INTO batch_runs (tenant_id, kind, status, total)
         VALUES ($1, 'image_ingest', 'queued', $2)
         ON CONFLICT (tenant_id, kind) WHERE status IN ('queued', 'running') AND kind = 'image_ingest'
         DO NOTHING
         RETURNING *`,
        [tenantId, total]
      );

      if (!inserted.rows[0]) {
        const existing = await client.query(
          `SELECT * FROM batch_runs
           WHERE tenant_id = $1 AND kind = 'image_ingest' AND status IN ('queued', 'running')
           LIMIT 1`,
          [tenantId]
        );
        await client.query("COMMIT");
        return { batch: mapBatchRow(existing.rows[0]!, true), created: false };
      }

      const batch = mapBatchRow(inserted.rows[0], false);
      for (const imageId of uniqueImageIds) {
        const tagRes = await client.query<{ id: string }>(
          `INSERT INTO job_items (batch_run_id, stage, image_id, status, max_attempts)
           VALUES ($1, 'tag_image', $2, 'queued', $3)
           RETURNING id`,
          [batch.id, imageId, maxAttempts]
        );
        const tagItemId = tagRes.rows[0]!.id;
        await client.query(
          `INSERT INTO job_items (batch_run_id, stage, image_id, depends_on_item_id, status, max_attempts)
           VALUES ($1, 'embed_image', $2, $3, 'queued', $4)`,
          [batch.id, imageId, tagItemId, maxAttempts]
        );
      }

      if (uniqueImageIds.length === 0) {
        await client.query(
          `UPDATE batch_runs SET status = 'completed', finished_at = now() WHERE id = $1`,
          [batch.id]
        );
        batch.status = "completed";
        batch.finishedAt = new Date();
      }

      await client.query("COMMIT");
      return { batch, created: true };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async enqueuePostEmbedJob(
    tenantId: string,
    postId: string,
    maxAttempts: number
  ): Promise<BatchSummary> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const batchRes = await client.query(
        `INSERT INTO batch_runs (tenant_id, kind, status, total)
         VALUES ($1, 'post_embed', 'queued', 1)
         RETURNING *`,
        [tenantId]
      );
      const batch = mapBatchRow(batchRes.rows[0]!);
      await client.query(
        `INSERT INTO job_items (batch_run_id, stage, post_id, status, max_attempts)
         VALUES ($1, 'embed_post', $2, 'queued', $3)`,
        [batch.id, postId, maxAttempts]
      );
      await client.query("COMMIT");
      return batch;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async getBatchDetail(tenantId: string, batchRunId: string): Promise<BatchDetail | null> {
    const batchRes = await this.pool.query(
      `SELECT * FROM batch_runs WHERE id = $1 AND tenant_id = $2`,
      [batchRunId, tenantId]
    );
    if (!batchRes.rows[0]) {
      return null;
    }

    const itemsRes = await this.pool.query(
      `SELECT j.*, b.tenant_id
       FROM job_items j
       JOIN batch_runs b ON b.id = j.batch_run_id
       WHERE j.batch_run_id = $1 AND b.tenant_id = $2
       ORDER BY j.created_at ASC, j.stage ASC`,
      [batchRunId, tenantId]
    );
    const items = itemsRes.rows.map(mapJobRow);
    const counts: BatchCounts = {
      queued: 0,
      running: 0,
      succeeded: 0,
      flagged: 0,
      failed: 0,
      dead: 0,
      skipped: 0
    };
    for (const item of items) {
      counts[item.status] += 1;
    }
    return {
      ...mapBatchRow(batchRes.rows[0]),
      counts,
      items
    };
  }

  async getLatestPostEmbedItem(tenantId: string, postId: string): Promise<JobItem | null> {
    const res = await this.pool.query(
      `SELECT j.*, b.tenant_id
       FROM job_items j
       JOIN batch_runs b ON b.id = j.batch_run_id
       WHERE j.post_id = $1 AND b.tenant_id = $2 AND j.stage = 'embed_post'
       ORDER BY j.created_at DESC
       LIMIT 1`,
      [postId, tenantId]
    );
    return res.rows[0] ? mapJobRow(res.rows[0]) : null;
  }

  async claimNextItem(workerId: string, now = new Date()): Promise<JobItem | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const pick = await client.query<{ id: string; batch_run_id: string }>(
        `SELECT j.id, j.batch_run_id
         FROM job_items j
         LEFT JOIN job_items dep ON dep.id = j.depends_on_item_id
         WHERE j.status = 'queued'
           AND j.run_after <= $1
           AND (j.depends_on_item_id IS NULL OR dep.status = 'succeeded')
         ORDER BY j.created_at ASC
         FOR UPDATE OF j SKIP LOCKED
         LIMIT 1`,
        [now]
      );
      if (!pick.rows[0]) {
        await client.query("COMMIT");
        return null;
      }

      const updated = await client.query(
        `UPDATE job_items j
         SET status = 'running',
             locked_by = $2,
             locked_at = $3,
             attempts = j.attempts + 1,
             updated_at = $3
         FROM batch_runs b
         WHERE j.id = $1 AND b.id = j.batch_run_id
         RETURNING j.*, b.tenant_id`,
        [pick.rows[0].id, workerId, now]
      );
      await client.query(
        `UPDATE batch_runs
         SET status = 'running', started_at = COALESCE(started_at, $2)
         WHERE id = $1 AND status = 'queued'`,
        [pick.rows[0].batch_run_id, now]
      );
      await client.query("COMMIT");
      return mapJobRow(updated.rows[0]!);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async markSucceeded(itemId: string): Promise<void> {
    const res = await this.pool.query<{ batch_run_id: string }>(
      `UPDATE job_items
       SET status = 'succeeded', locked_by = NULL, locked_at = NULL, updated_at = now()
       WHERE id = $1
       RETURNING batch_run_id`,
      [itemId]
    );
    if (res.rows[0]) {
      await this.recomputeBatchStatus(res.rows[0].batch_run_id);
    }
  }

  async markFlaggedAndSkipDependents(itemId: string, reason: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const res = await client.query<{ batch_run_id: string }>(
        `UPDATE job_items
         SET status = 'flagged', last_error = $2, locked_by = NULL, locked_at = NULL, updated_at = now()
         WHERE id = $1
         RETURNING batch_run_id`,
        [itemId, reason]
      );
      await this.skipDependents(client, itemId, reason);
      await client.query("COMMIT");
      if (res.rows[0]) {
        await this.recomputeBatchStatus(res.rows[0].batch_run_id);
      }
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async markDeadAndSkipDependents(itemId: string, errorCode: string): Promise<JobItem> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const res = await client.query(
        `UPDATE job_items j
         SET status = 'dead', last_error = $2, locked_by = NULL, locked_at = NULL, updated_at = now()
         FROM batch_runs b
         WHERE j.id = $1 AND b.id = j.batch_run_id
         RETURNING j.*, b.tenant_id`,
        [itemId, errorCode]
      );
      await this.skipDependents(client, itemId, `DEPENDENCY_DEAD: ${errorCode}`);
      await client.query("COMMIT");
      const item = mapJobRow(res.rows[0]!);
      await this.recomputeBatchStatus(item.batchRunId);
      return item;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  private async skipDependents(client: PoolClient, itemId: string, reason: string): Promise<void> {
    await client.query(
      `UPDATE job_items
       SET status = 'skipped', last_error = $2, updated_at = now()
       WHERE depends_on_item_id = $1 AND status = 'queued'`,
      [itemId, reason]
    );
  }

  async scheduleRetry(itemId: string, runAfter: Date, errorCode: string): Promise<void> {
    await this.pool.query(
      `UPDATE job_items
       SET status = 'queued',
           run_after = $2,
           last_error = $3,
           locked_by = NULL,
           locked_at = NULL,
           updated_at = now()
       WHERE id = $1`,
      [itemId, runAfter, errorCode]
    );
  }

  async reclaimStaleLeases(leaseSeconds: number, now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - leaseSeconds * 1000);
    const res = await this.pool.query(
      `UPDATE job_items
       SET status = 'queued', locked_by = NULL, locked_at = NULL, updated_at = $2
       WHERE status = 'running' AND locked_at < $1`,
      [cutoff, now]
    );
    return res.rowCount ?? 0;
  }

  async recomputeBatchStatus(batchRunId: string): Promise<BatchStatus> {
    const countsRes = await this.pool.query<{ status: JobStatus; cnt: string }>(
      `SELECT status, count(*)::text AS cnt
       FROM job_items
       WHERE batch_run_id = $1
       GROUP BY status`,
      [batchRunId]
    );
    const counts = new Map<JobStatus, number>();
    for (const row of countsRes.rows) {
      counts.set(row.status, Number(row.cnt));
    }

    const active = (counts.get("queued") ?? 0) + (counts.get("running") ?? 0);
    if (active > 0) {
      return "running";
    }

    const failures = (counts.get("dead") ?? 0) + (counts.get("failed") ?? 0);
    const finalStatus: BatchStatus = failures > 0 ? "completed_with_failures" : "completed";
    await this.pool.query(
      `UPDATE batch_runs
       SET status = $2, finished_at = COALESCE(finished_at, now())
       WHERE id = $1`,
      [batchRunId, finalStatus]
    );
    return finalStatus;
  }
}
