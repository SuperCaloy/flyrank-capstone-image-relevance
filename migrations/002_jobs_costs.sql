CREATE TABLE IF NOT EXISTS batch_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL DEFAULT 'default' REFERENCES tenants(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('image_ingest', 'post_embed')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'completed_with_failures', 'failed')),
  total int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_batch_runs_active_ingest
  ON batch_runs (tenant_id, kind)
  WHERE status IN ('queued', 'running') AND kind = 'image_ingest';

CREATE INDEX IF NOT EXISTS idx_batch_runs_tenant_kind_created
  ON batch_runs (tenant_id, kind, created_at DESC);

CREATE TABLE IF NOT EXISTS job_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_run_id uuid NOT NULL REFERENCES batch_runs(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('tag_image', 'embed_image', 'embed_post')),
  image_id uuid REFERENCES images(id) ON DELETE CASCADE,
  post_id uuid REFERENCES posts(id) ON DELETE CASCADE,
  depends_on_item_id uuid REFERENCES job_items(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'flagged', 'failed', 'dead', 'skipped')),
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  run_after timestamptz NOT NULL DEFAULT now(),
  locked_by text,
  locked_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (stage = 'embed_post' AND post_id IS NOT NULL AND image_id IS NULL)
    OR (stage <> 'embed_post' AND image_id IS NOT NULL AND post_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_job_items_batch_stage_image
  ON job_items (batch_run_id, stage, image_id)
  WHERE image_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_job_items_batch_stage_post
  ON job_items (batch_run_id, stage, post_id)
  WHERE post_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_job_items_status_run_after ON job_items (status, run_after);
CREATE INDEX IF NOT EXISTS idx_job_items_batch_status ON job_items (batch_run_id, status);
CREATE INDEX IF NOT EXISTS idx_job_items_depends_on ON job_items (depends_on_item_id);

CREATE TABLE IF NOT EXISTS ai_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL DEFAULT 'default' REFERENCES tenants(id) ON DELETE CASCADE,
  batch_run_id uuid REFERENCES batch_runs(id) ON DELETE SET NULL,
  job_item_id uuid REFERENCES job_items(id) ON DELETE SET NULL,
  provider text NOT NULL,
  model text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('vision', 'embedding')),
  target_type text NOT NULL CHECK (target_type IN ('image', 'post')),
  target_id uuid,
  attempt int NOT NULL,
  status text NOT NULL CHECK (status IN ('success', 'invalid_output', 'error', 'rate_limited', 'budget_exceeded')),
  input_tokens int NOT NULL DEFAULT 0,
  output_tokens int NOT NULL DEFAULT 0,
  estimated_cost_usd numeric(12, 8) NOT NULL DEFAULT 0,
  billed_cost_usd numeric(12, 8) NOT NULL DEFAULT 0,
  latency_ms int,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_calls_tenant_created_at ON ai_calls (tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_calls_batch_run_id ON ai_calls (batch_run_id);
CREATE INDEX IF NOT EXISTS idx_ai_calls_operation_model ON ai_calls (operation, model);
CREATE INDEX IF NOT EXISTS idx_ai_calls_target ON ai_calls (target_type, target_id);
