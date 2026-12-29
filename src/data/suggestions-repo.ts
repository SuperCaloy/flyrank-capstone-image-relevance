import type { Pool } from "pg";
import type { GuardReason } from "../domain/guard.js";

export type MatchMode = "ranked" | "forced";
export type MatchOutcome = "matched" | "no_confident_match";
export type SuggestionDecision = "accepted" | "rejected";

export interface MatchRunThresholds {
  minSimilarity: number;
  minImageConfidence: number;
  topK: number;
  embeddingModel: string;
  embeddingDimensions: number;
}

export interface NoMatchInfo {
  code: "NO_CONFIDENT_MATCH";
  message: string;
  considered: number;
  bestCandidate: {
    imageId: string;
    fileName: string;
    subject: string;
    similarity: number;
    confidence: number;
    reasons: GuardReason[];
  } | null;
}

export interface MatchRunRecord {
  id: string;
  tenantId: string;
  postId: string;
  mode: MatchMode;
  outcome: MatchOutcome;
  thresholds: MatchRunThresholds;
  noMatch: NoMatchInfo | null;
  createdAt: Date;
}

export interface SuggestionRecord {
  id: string;
  tenantId: string;
  runId: string;
  postId: string;
  imageId: string;
  rankOrder: number;
  similarity: number;
  confidence: number;
  finalScore: number;
  decision: SuggestionDecision;
  reasons: GuardReason[];
  createdAt: Date;
}

export interface SuggestionListItem extends SuggestionRecord {
  imageFileName: string;
  imageSubject: string | null;
  imageCategory: string | null;
  postTitle: string;
  postSlug: string;
  review: {
    action: "approve" | "reject";
    reviewer: string;
    note: string | null;
    updatedAt: Date;
  } | null;
}

export interface SuggestionDetail extends SuggestionListItem {
  imageCaption: string | null;
  imageAttributes: string[];
  imageStatus: string;
  imageFlagReason: string | null;
  postCategory: string;
  thresholds: MatchRunThresholds;
}

export interface CreateMatchRunInput {
  tenantId: string;
  postId: string;
  mode: MatchMode;
  outcome: MatchOutcome;
  thresholds: MatchRunThresholds;
  noMatch: NoMatchInfo | null;
  suggestions: Array<{
    imageId: string;
    rankOrder: number;
    similarity: number;
    confidence: number;
    finalScore: number;
    decision: SuggestionDecision;
    reasons: GuardReason[];
  }>;
}

export interface SuggestionsFilter {
  postId?: string;
  decision?: SuggestionDecision;
  reviewed?: boolean;
}

export interface SuggestionsRepository {
  createMatchRunWithSuggestions(input: CreateMatchRunInput): Promise<{
    run: MatchRunRecord;
    suggestions: SuggestionRecord[];
  }>;
  list(tenantId: string, filter: SuggestionsFilter): Promise<SuggestionListItem[]>;
  listRecentForImage(tenantId: string, imageId: string, limit?: number): Promise<SuggestionListItem[]>;
  getDetail(tenantId: string, suggestionId: string): Promise<SuggestionDetail | null>;
}

function mapSuggestionRow(row: Record<string, unknown>): SuggestionRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    runId: String(row.run_id),
    postId: String(row.post_id),
    imageId: String(row.image_id),
    rankOrder: Number(row.rank_order),
    similarity: Number(row.similarity),
    confidence: Number(row.confidence),
    finalScore: Number(row.final_score),
    decision: row.decision as SuggestionDecision,
    reasons: (row.reasons as GuardReason[]) ?? [],
    createdAt: new Date(row.created_at as string | Date)
  };
}

function mapListRow(row: Record<string, unknown>): SuggestionListItem {
  const hasReview = row.review_action !== null && row.review_action !== undefined;
  return {
    ...mapSuggestionRow(row),
    imageFileName: String(row.image_file_name),
    imageSubject: row.image_subject ? String(row.image_subject) : null,
    imageCategory: row.image_category ? String(row.image_category) : null,
    postTitle: String(row.post_title),
    postSlug: String(row.post_slug),
    review: hasReview
      ? {
          action: row.review_action as "approve" | "reject",
          reviewer: String(row.reviewer),
          note: row.review_note ? String(row.review_note) : null,
          updatedAt: new Date(row.review_updated_at as string | Date)
        }
      : null
  };
}

export class PgSuggestionsRepository implements SuggestionsRepository {
  constructor(private readonly pool: Pool) {}

  async createMatchRunWithSuggestions(input: CreateMatchRunInput): Promise<{
    run: MatchRunRecord;
    suggestions: SuggestionRecord[];
  }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const runRes = await client.query(
        `INSERT INTO match_runs (tenant_id, post_id, mode, outcome, thresholds, no_match)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          input.tenantId,
          input.postId,
          input.mode,
          input.outcome,
          JSON.stringify(input.thresholds),
          input.noMatch ? JSON.stringify(input.noMatch) : null
        ]
      );
      const r = runRes.rows[0]!;
      const run: MatchRunRecord = {
        id: String(r.id),
        tenantId: String(r.tenant_id),
        postId: String(r.post_id),
        mode: r.mode as MatchMode,
        outcome: r.outcome as MatchOutcome,
        thresholds: r.thresholds as MatchRunThresholds,
        noMatch: (r.no_match as NoMatchInfo | null) ?? null,
        createdAt: new Date(r.created_at as string | Date)
      };

      const suggestions: SuggestionRecord[] = [];
      for (const s of input.suggestions) {
        const sRes = await client.query(
          `INSERT INTO suggestions (
             tenant_id, run_id, post_id, image_id, rank_order,
             similarity, confidence, final_score, decision, reasons
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           RETURNING *`,
          [
            input.tenantId,
            run.id,
            input.postId,
            s.imageId,
            s.rankOrder,
            s.similarity,
            s.confidence,
            s.finalScore,
            s.decision,
            JSON.stringify(s.reasons)
          ]
        );
        suggestions.push(mapSuggestionRow(sRes.rows[0]!));
      }

      await client.query("COMMIT");
      return { run, suggestions };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async list(tenantId: string, filter: SuggestionsFilter): Promise<SuggestionListItem[]> {
    const clauses = ["s.tenant_id = $1"];
    const params: unknown[] = [tenantId];

    if (filter.postId) {
      params.push(filter.postId);
      clauses.push(`s.post_id = $${params.length}`);
    }
    if (filter.decision) {
      params.push(filter.decision);
      clauses.push(`s.decision = $${params.length}`);
    }
    if (filter.reviewed === true) {
      clauses.push(`r.suggestion_id IS NOT NULL`);
    } else if (filter.reviewed === false) {
      clauses.push(`r.suggestion_id IS NULL`);
    }

    const res = await this.pool.query(
      `SELECT s.*,
              i.file_name AS image_file_name,
              m.subject AS image_subject,
              m.category AS image_category,
              p.title AS post_title,
              p.slug AS post_slug,
              r.action AS review_action,
              r.reviewer,
              r.note AS review_note,
              r.updated_at AS review_updated_at
       FROM suggestions s
       JOIN images i ON i.id = s.image_id
       LEFT JOIN image_metadata m ON m.image_id = s.image_id
       JOIN posts p ON p.id = s.post_id
       LEFT JOIN reviews r ON r.suggestion_id = s.id
       WHERE ${clauses.join(" AND ")}
       ORDER BY s.created_at DESC, s.rank_order ASC`,
      params
    );
    return res.rows.map(mapListRow);
  }

  async listRecentForImage(
    tenantId: string,
    imageId: string,
    limit = 10
  ): Promise<SuggestionListItem[]> {
    const res = await this.pool.query(
      `SELECT s.*,
              i.file_name AS image_file_name,
              m.subject AS image_subject,
              m.category AS image_category,
              p.title AS post_title,
              p.slug AS post_slug,
              r.action AS review_action,
              r.reviewer,
              r.note AS review_note,
              r.updated_at AS review_updated_at
       FROM suggestions s
       JOIN images i ON i.id = s.image_id
       LEFT JOIN image_metadata m ON m.image_id = s.image_id
       JOIN posts p ON p.id = s.post_id
       LEFT JOIN reviews r ON r.suggestion_id = s.id
       WHERE s.tenant_id = $1 AND s.image_id = $2
       ORDER BY s.created_at DESC
       LIMIT $3`,
      [tenantId, imageId, limit]
    );
    return res.rows.map(mapListRow);
  }

  async getDetail(tenantId: string, suggestionId: string): Promise<SuggestionDetail | null> {
    const res = await this.pool.query(
      `SELECT s.*,
              i.file_name AS image_file_name,
              i.status AS image_status,
              m.subject AS image_subject,
              m.category AS image_category,
              m.caption AS image_caption,
              m.attributes AS image_attributes,
              m.flag_reason AS image_flag_reason,
              p.title AS post_title,
              p.slug AS post_slug,
              p.category AS post_category,
              mr.thresholds AS run_thresholds,
              r.action AS review_action,
              r.reviewer,
              r.note AS review_note,
              r.updated_at AS review_updated_at
       FROM suggestions s
       JOIN images i ON i.id = s.image_id
       LEFT JOIN image_metadata m ON m.image_id = s.image_id
       JOIN posts p ON p.id = s.post_id
       JOIN match_runs mr ON mr.id = s.run_id
       LEFT JOIN reviews r ON r.suggestion_id = s.id
       WHERE s.id = $1 AND s.tenant_id = $2`,
      [suggestionId, tenantId]
    );
    if (!res.rows[0]) return null;
    const row = res.rows[0];
    return {
      ...mapListRow(row),
      imageCaption: row.image_caption ? String(row.image_caption) : null,
      imageAttributes: (row.image_attributes as string[]) ?? [],
      imageStatus: String(row.image_status),
      imageFlagReason: row.image_flag_reason ? String(row.image_flag_reason) : null,
      postCategory: String(row.post_category),
      thresholds: row.run_thresholds as MatchRunThresholds
    };
  }
}
