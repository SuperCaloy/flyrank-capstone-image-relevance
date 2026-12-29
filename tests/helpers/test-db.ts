import { Client, Pool } from "pg";
import { runMigrations } from "../../scripts/migrate.js";

export function resolveTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.TEST_DATABASE_URL?.trim();
  if (explicit) {
    return explicit;
  }
  const base = env.DATABASE_URL?.trim();
  if (base) {
    const parsed = new URL(base);
    const dbName = parsed.pathname.replace(/^\//, "");
    if (dbName && !dbName.endsWith("_test")) {
      parsed.pathname = `/${dbName}_test`;
    }
    return parsed.toString();
  }
  return "postgresql://postgres:postgres@localhost:5432/image_relevance_test";
}

const DEFAULT_TEST_DB_URL = resolveTestDatabaseUrl();

async function ensureDatabaseExists(connectionString: string): Promise<void> {
  const url = new URL(connectionString);
  const dbName = url.pathname.replace(/^\//, "");
  if (!dbName || dbName === "postgres") {
    return;
  }
  const adminUrl = new URL(connectionString);
  adminUrl.pathname = "/postgres";
  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (exists.rowCount === 0) {
      const safeName = dbName.replace(/"/g, '""');
      await client.query(`CREATE DATABASE "${safeName}"`);
    }
  } finally {
    await client.end();
  }
}

export async function createTestDb(): Promise<{ pool: Pool; databaseUrl: string }> {
  await ensureDatabaseExists(DEFAULT_TEST_DB_URL);
  const pool = new Pool({ connectionString: DEFAULT_TEST_DB_URL });
  await runMigrations(pool);
  return { pool, databaseUrl: DEFAULT_TEST_DB_URL };
}

export async function resetTestDb(pool: Pool): Promise<void> {
  await pool.query(`
    TRUNCATE TABLE
      reviews,
      suggestions,
      match_runs,
      ai_calls,
      job_items,
      batch_runs,
      post_embeddings,
      posts,
      image_embeddings,
      image_metadata,
      images
    CASCADE
  `);
  await pool.query(`DELETE FROM tenants WHERE id <> 'default'`);
  await pool.query(`
    INSERT INTO tenants (id, name)
    VALUES ('default', 'Default Tenant')
    ON CONFLICT (id) DO NOTHING
  `);
}
