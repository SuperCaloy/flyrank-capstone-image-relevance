import type { Pool } from "pg";

export interface PostRecord {
  id: string;
  tenantId: string;
  slug: string;
  title: string;
  body: string;
  category: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreatePostInput {
  tenantId: string;
  slug: string;
  title: string;
  body: string;
  category: string;
}

export interface PostsRepository {
  insert(input: CreatePostInput): Promise<{ post: PostRecord; inserted: boolean }>;
  getById(tenantId: string, postId: string): Promise<PostRecord | null>;
  getBySlug(tenantId: string, slug: string): Promise<PostRecord | null>;
  list(tenantId: string, slug?: string): Promise<PostRecord[]>;
}

function mapPostRow(row: Record<string, unknown>): PostRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    slug: String(row.slug),
    title: String(row.title),
    body: String(row.body),
    category: String(row.category),
    createdAt: new Date(row.created_at as string | Date),
    updatedAt: new Date(row.updated_at as string | Date)
  };
}

export class PgPostsRepository implements PostsRepository {
  constructor(private readonly pool: Pool) {}

  async insert(input: CreatePostInput): Promise<{ post: PostRecord; inserted: boolean }> {
    const res = await this.pool.query(
      `INSERT INTO posts (tenant_id, slug, title, body, category)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, slug) DO NOTHING
       RETURNING *`,
      [input.tenantId, input.slug, input.title, input.body, input.category.toLowerCase()]
    );
    if (res.rows[0]) {
      return { post: mapPostRow(res.rows[0]), inserted: true };
    }
    const existing = await this.pool.query(
      `SELECT * FROM posts WHERE tenant_id = $1 AND slug = $2`,
      [input.tenantId, input.slug]
    );
    return { post: mapPostRow(existing.rows[0]!), inserted: false };
  }

  async getById(tenantId: string, postId: string): Promise<PostRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM posts WHERE id = $1 AND tenant_id = $2`,
      [postId, tenantId]
    );
    return res.rows[0] ? mapPostRow(res.rows[0]) : null;
  }

  async getBySlug(tenantId: string, slug: string): Promise<PostRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM posts WHERE tenant_id = $1 AND slug = $2`,
      [tenantId, slug]
    );
    return res.rows[0] ? mapPostRow(res.rows[0]) : null;
  }

  async list(tenantId: string, slug?: string): Promise<PostRecord[]> {
    if (slug) {
      const post = await this.getBySlug(tenantId, slug);
      return post ? [post] : [];
    }
    const res = await this.pool.query(
      `SELECT * FROM posts WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [tenantId]
    );
    return res.rows.map(mapPostRow);
  }
}
