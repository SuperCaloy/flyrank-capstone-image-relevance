import type { Pool } from "pg";
import type { AiOperation } from "../domain/cost.js";

export type AiCallStatus =
  | "success"
  | "invalid_output"
  | "error"
  | "rate_limited"
  | "budget_exceeded";

export interface RecordAiCallInput {
  tenantId: string;
  batchRunId: string | null;
  jobItemId: string | null;
  provider: string;
  model: string;
  operation: AiOperation;
  targetType: "image" | "post";
  targetId: string | null;
  attempt: number;
  status: AiCallStatus;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  billedCostUsd: number;
  latencyMs: number | null;
  errorCode: string | null;
}

export interface AiCallRecord extends RecordAiCallInput {
  id: string;
  createdAt: Date;
}

export interface CostSummary {
  totalEstimatedUsd: number;
  totalBilledUsd: number;
  calls: number;
  byModel: Array<{
    model: string;
    calls: number;
    estimatedUsd: number;
    billedUsd: number;
  }>;
  byOperation: Array<{
    operation: AiOperation;
    calls: number;
    estimatedUsd: number;
    billedUsd: number;
  }>;
  byDay: Array<{
    day: string;
    calls: number;
    estimatedUsd: number;
    billedUsd: number;
  }>;
}

export interface CostsRepository {
  recordCall(input: RecordAiCallInput): Promise<AiCallRecord>;
  getSpentTodayUsd(tenantId: string): Promise<number>;
  getRunSpentUsd(tenantId: string, batchRunId: string): Promise<number>;
  getSummary(tenantId: string, batchRunId?: string): Promise<CostSummary>;
  listRecentForTarget(
    tenantId: string,
    targetType: "image" | "post",
    targetId: string,
    limit?: number
  ): Promise<AiCallRecord[]>;
}

function round8(value: number): number {
  return Math.round(value * 100_000_000) / 100_000_000;
}

function mapCallRow(row: Record<string, unknown>): AiCallRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    batchRunId: row.batch_run_id ? String(row.batch_run_id) : null,
    jobItemId: row.job_item_id ? String(row.job_item_id) : null,
    provider: String(row.provider),
    model: String(row.model),
    operation: row.operation as AiOperation,
    targetType: row.target_type as "image" | "post",
    targetId: row.target_id ? String(row.target_id) : null,
    attempt: Number(row.attempt),
    status: row.status as AiCallStatus,
    inputTokens: Number(row.input_tokens),
    outputTokens: Number(row.output_tokens),
    estimatedCostUsd: Number(row.estimated_cost_usd),
    billedCostUsd: Number(row.billed_cost_usd),
    latencyMs: row.latency_ms !== null && row.latency_ms !== undefined ? Number(row.latency_ms) : null,
    errorCode: row.error_code ? String(row.error_code) : null,
    createdAt: new Date(row.created_at as string | Date)
  };
}

export class PgCostsRepository implements CostsRepository {
  constructor(private readonly pool: Pool) {}

  async recordCall(input: RecordAiCallInput): Promise<AiCallRecord> {
    const res = await this.pool.query(
      `INSERT INTO ai_calls (
         tenant_id, batch_run_id, job_item_id, provider, model, operation,
         target_type, target_id, attempt, status, input_tokens, output_tokens,
         estimated_cost_usd, billed_cost_usd, latency_ms, error_code
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       RETURNING *`,
      [
        input.tenantId,
        input.batchRunId,
        input.jobItemId,
        input.provider,
        input.model,
        input.operation,
        input.targetType,
        input.targetId,
        input.attempt,
        input.status,
        input.inputTokens,
        input.outputTokens,
        input.estimatedCostUsd,
        input.billedCostUsd,
        input.latencyMs,
        input.errorCode
      ]
    );
    return mapCallRow(res.rows[0]!);
  }

  async getSpentTodayUsd(tenantId: string): Promise<number> {
    const res = await this.pool.query<{ total: string }>(
      `SELECT COALESCE(SUM(estimated_cost_usd), 0)::text AS total
       FROM ai_calls
       WHERE tenant_id = $1 AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
      [tenantId]
    );
    return round8(Number(res.rows[0]?.total ?? 0));
  }

  async getRunSpentUsd(tenantId: string, batchRunId: string): Promise<number> {
    const res = await this.pool.query<{ total: string }>(
      `SELECT COALESCE(SUM(estimated_cost_usd), 0)::text AS total
       FROM ai_calls
       WHERE tenant_id = $1 AND batch_run_id = $2`,
      [tenantId, batchRunId]
    );
    return round8(Number(res.rows[0]?.total ?? 0));
  }

  async getSummary(tenantId: string, batchRunId?: string): Promise<CostSummary> {
    const params: unknown[] = [tenantId];
    const where = batchRunId
      ? (params.push(batchRunId), "tenant_id = $1 AND batch_run_id = $2")
      : "tenant_id = $1";

    const totalsRes = await this.pool.query<{ calls: string; est: string; billed: string }>(
      `SELECT count(*)::text AS calls,
              COALESCE(SUM(estimated_cost_usd), 0)::text AS est,
              COALESCE(SUM(billed_cost_usd), 0)::text AS billed
       FROM ai_calls WHERE ${where}`,
      params
    );

    const byModelRes = await this.pool.query<{ model: string; calls: string; est: string; billed: string }>(
      `SELECT model, count(*)::text AS calls,
              COALESCE(SUM(estimated_cost_usd), 0)::text AS est,
              COALESCE(SUM(billed_cost_usd), 0)::text AS billed
       FROM ai_calls WHERE ${where}
       GROUP BY model ORDER BY model`,
      params
    );

    const byOpRes = await this.pool.query<{ operation: AiOperation; calls: string; est: string; billed: string }>(
      `SELECT operation, count(*)::text AS calls,
              COALESCE(SUM(estimated_cost_usd), 0)::text AS est,
              COALESCE(SUM(billed_cost_usd), 0)::text AS billed
       FROM ai_calls WHERE ${where}
       GROUP BY operation ORDER BY operation`,
      params
    );

    const byDayRes = await this.pool.query<{ day: string; calls: string; est: string; billed: string }>(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
              count(*)::text AS calls,
              COALESCE(SUM(estimated_cost_usd), 0)::text AS est,
              COALESCE(SUM(billed_cost_usd), 0)::text AS billed
       FROM ai_calls WHERE ${where}
       GROUP BY day ORDER BY day`,
      params
    );

    const tot = totalsRes.rows[0];
    return {
      totalEstimatedUsd: round8(Number(tot?.est ?? 0)),
      totalBilledUsd: round8(Number(tot?.billed ?? 0)),
      calls: Number(tot?.calls ?? 0),
      byModel: byModelRes.rows.map((r) => ({
        model: r.model,
        calls: Number(r.calls),
        estimatedUsd: round8(Number(r.est)),
        billedUsd: round8(Number(r.billed))
      })),
      byOperation: byOpRes.rows.map((r) => ({
        operation: r.operation,
        calls: Number(r.calls),
        estimatedUsd: round8(Number(r.est)),
        billedUsd: round8(Number(r.billed))
      })),
      byDay: byDayRes.rows.map((r) => ({
        day: r.day,
        calls: Number(r.calls),
        estimatedUsd: round8(Number(r.est)),
        billedUsd: round8(Number(r.billed))
      }))
    };
  }

  async listRecentForTarget(
    tenantId: string,
    targetType: "image" | "post",
    targetId: string,
    limit = 10
  ): Promise<AiCallRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM ai_calls
       WHERE tenant_id = $1 AND target_type = $2 AND target_id = $3
       ORDER BY created_at DESC
       LIMIT $4`,
      [tenantId, targetType, targetId, limit]
    );
    return res.rows.map(mapCallRow);
  }
}
