import type { Pool } from "pg";

export interface EmbeddingRecord {
  model: string;
  dimensions: number;
  vector: number[];
}

export interface VectorCandidateRow {
  imageId: string;
  fileName: string;
  relativePath: string;
  status: string;
  subject: string;
  canonicalSubject: string | null;
  category: string;
  attributes: string[];
  caption: string;
  confidence: number;
  similarity: number;
}

export interface EmbeddingsRepository {
  upsertImageEmbedding(imageId: string, record: EmbeddingRecord): Promise<void>;
  getImageEmbedding(tenantId: string, imageId: string, model: string): Promise<EmbeddingRecord | null>;
  upsertPostEmbedding(postId: string, record: EmbeddingRecord): Promise<void>;
  getPostEmbedding(tenantId: string, postId: string, model: string): Promise<EmbeddingRecord | null>;
  findNearestTaggedImages(params: {
    tenantId: string;
    model: string;
    dimensions: number;
    queryVector: number[];
    limit: number;
  }): Promise<VectorCandidateRow[]>;
  getCandidateWithSimilarity(params: {
    tenantId: string;
    model: string;
    dimensions: number;
    queryVector: number[];
    imageId: string;
  }): Promise<VectorCandidateRow | null>;
}

function toVectorLiteral(vec: number[]): string {
  return `[${vec.map((v) => Number(v)).join(",")}]`;
}

function parseVectorLiteral(raw: unknown): number[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => Number(v));
  }
  const text = String(raw).trim().replace(/^\[/, "").replace(/\]$/, "");
  if (!text) return [];
  return text.split(",").map((s) => Number(s));
}

function round5(value: number): number {
  return Math.round(value * 100_000) / 100_000;
}

export class PgEmbeddingsRepository implements EmbeddingsRepository {
  constructor(private readonly pool: Pool) {}

  async upsertImageEmbedding(imageId: string, record: EmbeddingRecord): Promise<void> {
    if (record.vector.length !== record.dimensions) {
      throw new Error(`EMBEDDING_DIMENSION_MISMATCH: expected ${record.dimensions}, got ${record.vector.length}`);
    }
    await this.pool.query(
      `INSERT INTO image_embeddings (image_id, model, dimensions, embedding)
       VALUES ($1, $2, $3, $4::vector)
       ON CONFLICT (image_id) DO UPDATE SET
         model = EXCLUDED.model,
         dimensions = EXCLUDED.dimensions,
         embedding = EXCLUDED.embedding,
         created_at = now()`,
      [imageId, record.model, record.dimensions, toVectorLiteral(record.vector)]
    );
  }

  async getImageEmbedding(
    tenantId: string,
    imageId: string,
    model: string
  ): Promise<EmbeddingRecord | null> {
    const res = await this.pool.query(
      `SELECT e.model, e.dimensions, e.embedding::text AS embedding_text
       FROM image_embeddings e
       JOIN images i ON i.id = e.image_id
       WHERE e.image_id = $1 AND i.tenant_id = $2 AND e.model = $3`,
      [imageId, tenantId, model]
    );
    if (!res.rows[0]) return null;
    return {
      model: String(res.rows[0].model),
      dimensions: Number(res.rows[0].dimensions),
      vector: parseVectorLiteral(res.rows[0].embedding_text)
    };
  }

  async upsertPostEmbedding(postId: string, record: EmbeddingRecord): Promise<void> {
    if (record.vector.length !== record.dimensions) {
      throw new Error(`EMBEDDING_DIMENSION_MISMATCH: expected ${record.dimensions}, got ${record.vector.length}`);
    }
    await this.pool.query(
      `INSERT INTO post_embeddings (post_id, model, dimensions, embedding)
       VALUES ($1, $2, $3, $4::vector)
       ON CONFLICT (post_id) DO UPDATE SET
         model = EXCLUDED.model,
         dimensions = EXCLUDED.dimensions,
         embedding = EXCLUDED.embedding,
         created_at = now()`,
      [postId, record.model, record.dimensions, toVectorLiteral(record.vector)]
    );
  }

  async getPostEmbedding(
    tenantId: string,
    postId: string,
    model: string
  ): Promise<EmbeddingRecord | null> {
    const res = await this.pool.query(
      `SELECT e.model, e.dimensions, e.embedding::text AS embedding_text
       FROM post_embeddings e
       JOIN posts p ON p.id = e.post_id
       WHERE e.post_id = $1 AND p.tenant_id = $2 AND e.model = $3`,
      [postId, tenantId, model]
    );
    if (!res.rows[0]) return null;
    return {
      model: String(res.rows[0].model),
      dimensions: Number(res.rows[0].dimensions),
      vector: parseVectorLiteral(res.rows[0].embedding_text)
    };
  }

  async findNearestTaggedImages(params: {
    tenantId: string;
    model: string;
    dimensions: number;
    queryVector: number[];
    limit: number;
  }): Promise<VectorCandidateRow[]> {
    const res = await this.pool.query(
      `SELECT i.id AS image_id,
              i.file_name,
              i.relative_path,
              i.status,
              m.subject,
              m.canonical_subject,
              m.category,
              m.attributes,
              m.caption,
              m.confidence,
              (1 - (e.embedding <=> $1::vector)) AS similarity
       FROM images i
       JOIN image_metadata m ON m.image_id = i.id
       JOIN image_embeddings e ON e.image_id = i.id
       WHERE i.tenant_id = $2
         AND i.status = 'tagged'
         AND e.model = $3
         AND e.dimensions = $4
       ORDER BY e.embedding <=> $1::vector ASC
       LIMIT $5`,
      [toVectorLiteral(params.queryVector), params.tenantId, params.model, params.dimensions, params.limit]
    );
    return res.rows.map((r) => ({
      imageId: String(r.image_id),
      fileName: String(r.file_name),
      relativePath: String(r.relative_path),
      status: String(r.status),
      subject: String(r.subject),
      canonicalSubject: r.canonical_subject ? String(r.canonical_subject) : null,
      category: String(r.category),
      attributes: (r.attributes as string[]) ?? [],
      caption: String(r.caption),
      confidence: Number(r.confidence),
      similarity: round5(Number(r.similarity))
    }));
  }

  async getCandidateWithSimilarity(params: {
    tenantId: string;
    model: string;
    dimensions: number;
    queryVector: number[];
    imageId: string;
  }): Promise<VectorCandidateRow | null> {
    const res = await this.pool.query(
      `SELECT i.id AS image_id,
              i.file_name,
              i.relative_path,
              i.status,
              m.subject,
              m.canonical_subject,
              m.category,
              m.attributes,
              m.caption,
              m.confidence,
              (1 - (e.embedding <=> $1::vector)) AS similarity
       FROM images i
       JOIN image_metadata m ON m.image_id = i.id
       JOIN image_embeddings e ON e.image_id = i.id
       WHERE i.tenant_id = $2
         AND i.id = $3
         AND e.model = $4
         AND e.dimensions = $5`,
      [toVectorLiteral(params.queryVector), params.tenantId, params.imageId, params.model, params.dimensions]
    );
    if (!res.rows[0]) return null;
    const r = res.rows[0];
    return {
      imageId: String(r.image_id),
      fileName: String(r.file_name),
      relativePath: String(r.relative_path),
      status: String(r.status),
      subject: String(r.subject),
      canonicalSubject: r.canonical_subject ? String(r.canonical_subject) : null,
      category: String(r.category),
      attributes: (r.attributes as string[]) ?? [],
      caption: String(r.caption),
      confidence: Number(r.confidence),
      similarity: round5(Number(r.similarity))
    };
  }
}
