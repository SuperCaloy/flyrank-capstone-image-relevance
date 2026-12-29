import type { Pool } from "pg";

export type ImageStatus = "pending" | "tagged" | "flagged" | "failed";

export interface ImageRecord {
  id: string;
  tenantId: string;
  fileName: string;
  relativePath: string;
  sha256: string;
  source: string;
  sourceUrl: string;
  photographer: string | null;
  license: string;
  licenseUrl: string;
  width: number | null;
  height: number | null;
  status: ImageStatus;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ImageMetadataRecord {
  imageId: string;
  subject: string;
  canonicalSubject: string | null;
  category: string;
  attributes: string[];
  caption: string;
  confidence: number;
  flagReason: string | null;
  model: string;
  promptVersion: string;
  rawResponse: unknown;
}

export interface ImageWithMetadata extends ImageRecord {
  metadata: ImageMetadataRecord | null;
  hasEmbedding: boolean;
}

export interface CreateImageInput {
  tenantId: string;
  fileName: string;
  relativePath: string;
  sha256: string;
  source: string;
  sourceUrl: string;
  photographer: string | null;
  license: string;
  licenseUrl: string;
  width?: number | null;
  height?: number | null;
}

export interface ImagesFilter {
  status?: ImageStatus;
  category?: string;
  subject?: string;
  limit: number;
  offset: number;
}

export interface ImagesRepository {
  insertIfAbsent(input: CreateImageInput): Promise<{ image: ImageRecord; inserted: boolean }>;
  getById(tenantId: string, imageId: string): Promise<ImageWithMetadata | null>;
  list(tenantId: string, filter: ImagesFilter): Promise<{ items: ImageWithMetadata[]; total: number }>;
  selectIdsForBatch(tenantId: string, imageIds?: string[]): Promise<{ ids: string[]; missingIds: string[] }>;
  saveMetadataAndStatus(params: {
    imageId: string;
    status: "tagged" | "flagged";
    metadata: Omit<ImageMetadataRecord, "imageId">;
  }): Promise<void>;
  markFailed(imageId: string, reason: string): Promise<void>;
}

function mapImageRow(row: Record<string, unknown>): ImageRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    fileName: String(row.file_name),
    relativePath: String(row.relative_path),
    sha256: String(row.sha256).trim(),
    source: String(row.source),
    sourceUrl: String(row.source_url),
    photographer: row.photographer ? String(row.photographer) : null,
    license: String(row.license),
    licenseUrl: String(row.license_url),
    width: row.width !== null && row.width !== undefined ? Number(row.width) : null,
    height: row.height !== null && row.height !== undefined ? Number(row.height) : null,
    status: row.status as ImageStatus,
    failureReason: row.failure_reason ? String(row.failure_reason) : null,
    createdAt: new Date(row.created_at as string | Date),
    updatedAt: new Date(row.updated_at as string | Date)
  };
}

function mapImageWithMetadataRow(row: Record<string, unknown>): ImageWithMetadata {
  const base = mapImageRow(row);
  const hasMeta = row.subject !== null && row.subject !== undefined;
  return {
    ...base,
    metadata: hasMeta
      ? {
          imageId: base.id,
          subject: String(row.subject),
          canonicalSubject: row.canonical_subject ? String(row.canonical_subject) : null,
          category: String(row.category),
          attributes: (row.attributes as string[]) ?? [],
          caption: String(row.caption),
          confidence: Number(row.confidence),
          flagReason: row.flag_reason ? String(row.flag_reason) : null,
          model: String(row.model),
          promptVersion: String(row.prompt_version),
          rawResponse: row.raw_response
        }
      : null,
    hasEmbedding: Boolean(row.has_embedding)
  };
}

export class PgImagesRepository implements ImagesRepository {
  constructor(private readonly pool: Pool) {}

  async insertIfAbsent(input: CreateImageInput): Promise<{ image: ImageRecord; inserted: boolean }> {
    const res = await this.pool.query(
      `INSERT INTO images (tenant_id, file_name, relative_path, sha256, source, source_url, photographer, license, license_url, width, height)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (tenant_id, sha256) DO NOTHING
       RETURNING *`,
      [
        input.tenantId,
        input.fileName,
        input.relativePath,
        input.sha256,
        input.source,
        input.sourceUrl,
        input.photographer,
        input.license,
        input.licenseUrl,
        input.width ?? null,
        input.height ?? null
      ]
    );
    if (res.rows[0]) {
      return { image: mapImageRow(res.rows[0]), inserted: true };
    }
    const existing = await this.pool.query(
      `SELECT * FROM images WHERE tenant_id = $1 AND sha256 = $2`,
      [input.tenantId, input.sha256]
    );
    return { image: mapImageRow(existing.rows[0]!), inserted: false };
  }

  async getById(tenantId: string, imageId: string): Promise<ImageWithMetadata | null> {
    const res = await this.pool.query(
      `SELECT i.*,
              m.subject, m.canonical_subject, m.category, m.attributes, m.caption,
              m.confidence, m.flag_reason, m.model, m.prompt_version, m.raw_response,
              (e.image_id IS NOT NULL) AS has_embedding
       FROM images i
       LEFT JOIN image_metadata m ON m.image_id = i.id
       LEFT JOIN image_embeddings e ON e.image_id = i.id
       WHERE i.id = $1 AND i.tenant_id = $2`,
      [imageId, tenantId]
    );
    return res.rows[0] ? mapImageWithMetadataRow(res.rows[0]) : null;
  }

  async list(
    tenantId: string,
    filter: ImagesFilter
  ): Promise<{ items: ImageWithMetadata[]; total: number }> {
    const clauses = ["i.tenant_id = $1"];
    const params: unknown[] = [tenantId];

    if (filter.status) {
      params.push(filter.status);
      clauses.push(`i.status = $${params.length}`);
    }
    if (filter.category) {
      params.push(filter.category.toLowerCase());
      clauses.push(`LOWER(m.category) = $${params.length}`);
    }
    if (filter.subject) {
      params.push(filter.subject.toLowerCase());
      clauses.push(`(LOWER(m.canonical_subject) = $${params.length} OR LOWER(m.subject) = $${params.length})`);
    }

    const where = clauses.join(" AND ");
    const countRes = await this.pool.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt
       FROM images i
       LEFT JOIN image_metadata m ON m.image_id = i.id
       WHERE ${where}`,
      params
    );

    const listParams = [...params, filter.limit, filter.offset];
    const itemsRes = await this.pool.query(
      `SELECT i.*,
              m.subject, m.canonical_subject, m.category, m.attributes, m.caption,
              m.confidence, m.flag_reason, m.model, m.prompt_version, m.raw_response,
              (e.image_id IS NOT NULL) AS has_embedding
       FROM images i
       LEFT JOIN image_metadata m ON m.image_id = i.id
       LEFT JOIN image_embeddings e ON e.image_id = i.id
       WHERE ${where}
       ORDER BY i.created_at ASC, i.file_name ASC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return {
      items: itemsRes.rows.map(mapImageWithMetadataRow),
      total: Number(countRes.rows[0]?.cnt ?? 0)
    };
  }

  async selectIdsForBatch(
    tenantId: string,
    imageIds?: string[]
  ): Promise<{ ids: string[]; missingIds: string[] }> {
    if (imageIds && imageIds.length > 0) {
      const unique = [...new Set(imageIds)];
      const res = await this.pool.query<{ id: string }>(
        `SELECT id FROM images WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [tenantId, unique]
      );
      const found = new Set(res.rows.map((r) => r.id));
      return {
        ids: unique.filter((id) => found.has(id)),
        missingIds: unique.filter((id) => !found.has(id))
      };
    }

    const res = await this.pool.query<{ id: string }>(
      `SELECT id FROM images
       WHERE tenant_id = $1 AND status IN ('pending', 'failed')
       ORDER BY created_at ASC`,
      [tenantId]
    );
    return { ids: res.rows.map((r) => r.id), missingIds: [] };
  }

  async saveMetadataAndStatus(params: {
    imageId: string;
    status: "tagged" | "flagged";
    metadata: Omit<ImageMetadataRecord, "imageId">;
  }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO image_metadata (
           image_id, subject, canonical_subject, category, attributes, caption,
           confidence, flag_reason, model, prompt_version, raw_response
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (image_id) DO UPDATE SET
           subject = EXCLUDED.subject,
           canonical_subject = EXCLUDED.canonical_subject,
           category = EXCLUDED.category,
           attributes = EXCLUDED.attributes,
           caption = EXCLUDED.caption,
           confidence = EXCLUDED.confidence,
           flag_reason = EXCLUDED.flag_reason,
           model = EXCLUDED.model,
           prompt_version = EXCLUDED.prompt_version,
           raw_response = EXCLUDED.raw_response,
           updated_at = now()`,
        [
          params.imageId,
          params.metadata.subject,
          params.metadata.canonicalSubject,
          params.metadata.category,
          params.metadata.attributes,
          params.metadata.caption,
          params.metadata.confidence,
          params.metadata.flagReason,
          params.metadata.model,
          params.metadata.promptVersion,
          JSON.stringify(params.metadata.rawResponse)
        ]
      );
      await client.query(
        `UPDATE images SET status = $2, failure_reason = NULL, updated_at = now() WHERE id = $1`,
        [params.imageId, params.status]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async markFailed(imageId: string, reason: string): Promise<void> {
    await this.pool.query(
      `UPDATE images SET status = 'failed', failure_reason = $2, updated_at = now() WHERE id = $1`,
      [imageId, reason]
    );
  }
}
