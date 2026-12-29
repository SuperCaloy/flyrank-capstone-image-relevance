CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS tenants (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO tenants (id, name)
VALUES ('default', 'Default Tenant')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL DEFAULT 'default' REFERENCES tenants(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  relative_path text NOT NULL,
  sha256 char(64) NOT NULL,
  source text NOT NULL,
  source_url text NOT NULL,
  photographer text,
  license text NOT NULL,
  license_url text NOT NULL,
  width int,
  height int,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'tagged', 'flagged', 'failed')),
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, file_name),
  UNIQUE (tenant_id, sha256),
  UNIQUE (tenant_id, source_url)
);

CREATE INDEX IF NOT EXISTS idx_images_tenant_status ON images (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_images_tenant_created_at ON images (tenant_id, created_at);

CREATE TABLE IF NOT EXISTS image_metadata (
  image_id uuid PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
  subject text NOT NULL,
  canonical_subject text,
  category text NOT NULL,
  attributes text[] NOT NULL,
  caption text NOT NULL,
  confidence numeric(4, 3) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  flag_reason text,
  model text NOT NULL,
  prompt_version text NOT NULL,
  raw_response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_image_metadata_canonical_subject ON image_metadata (canonical_subject);
CREATE INDEX IF NOT EXISTS idx_image_metadata_category ON image_metadata (category);

CREATE TABLE IF NOT EXISTS image_embeddings (
  image_id uuid PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
  model text NOT NULL,
  dimensions int NOT NULL CHECK (dimensions > 0),
  embedding vector(768) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_image_embeddings_model_dim ON image_embeddings (model, dimensions);
CREATE INDEX IF NOT EXISTS idx_image_embeddings_hnsw
  ON image_embeddings USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL DEFAULT 'default' REFERENCES tenants(id) ON DELETE CASCADE,
  slug text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  category text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_posts_tenant_category ON posts (tenant_id, category);

CREATE TABLE IF NOT EXISTS post_embeddings (
  post_id uuid PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  model text NOT NULL,
  dimensions int NOT NULL CHECK (dimensions > 0),
  embedding vector(768) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_post_embeddings_model_dim ON post_embeddings (model, dimensions);
CREATE INDEX IF NOT EXISTS idx_post_embeddings_hnsw
  ON post_embeddings USING hnsw (embedding vector_cosine_ops);
