import type { Pool } from "pg";

export type ReviewAction = "approve" | "reject";

export interface ReviewRecord {
  suggestionId: string;
  action: ReviewAction;
  reviewer: string;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertReviewResult {
  review: ReviewRecord;
  created: boolean;
}

export interface ReviewsRepository {
  insertIfAbsent(input: {
    suggestionId: string;
    action: ReviewAction;
    reviewer: string;
    note: string | null;
  }): Promise<UpsertReviewResult>;
}

function mapReviewRow(row: Record<string, unknown>): ReviewRecord {
  return {
    suggestionId: String(row.suggestion_id),
    action: row.action as ReviewAction,
    reviewer: String(row.reviewer),
    note: row.note ? String(row.note) : null,
    createdAt: new Date(row.created_at as string | Date),
    updatedAt: new Date(row.updated_at as string | Date)
  };
}

export class PgReviewsRepository implements ReviewsRepository {
  constructor(private readonly pool: Pool) {}

  async insertIfAbsent(input: {
    suggestionId: string;
    action: ReviewAction;
    reviewer: string;
    note: string | null;
  }): Promise<UpsertReviewResult> {
    const inserted = await this.pool.query(
      `INSERT INTO reviews (suggestion_id, action, reviewer, note)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (suggestion_id) DO NOTHING
       RETURNING *`,
      [input.suggestionId, input.action, input.reviewer, input.note]
    );
    if (inserted.rows[0]) {
      return { review: mapReviewRow(inserted.rows[0]), created: true };
    }

    const existing = await this.pool.query(
      `SELECT * FROM reviews WHERE suggestion_id = $1`,
      [input.suggestionId]
    );
    return { review: mapReviewRow(existing.rows[0]!), created: false };
  }
}
