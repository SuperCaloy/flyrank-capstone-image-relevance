CREATE TABLE IF NOT EXISTS match_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL DEFAULT 'default' REFERENCES tenants(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('ranked', 'forced')),
  outcome text NOT NULL CHECK (outcome IN ('matched', 'no_confident_match')),
  thresholds jsonb NOT NULL,
  no_match jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_match_runs_tenant_post_created
  ON match_runs (tenant_id, post_id, created_at DESC);

CREATE TABLE IF NOT EXISTS suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL DEFAULT 'default' REFERENCES tenants(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES match_runs(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  image_id uuid NOT NULL REFERENCES images(id) ON DELETE CASCADE,
  rank_order int NOT NULL,
  similarity numeric(6, 5) NOT NULL,
  confidence numeric(4, 3) NOT NULL,
  final_score numeric(6, 5) NOT NULL,
  decision text NOT NULL CHECK (decision IN ('accepted', 'rejected')),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, image_id)
);

CREATE INDEX IF NOT EXISTS idx_suggestions_tenant_post_decision_rank
  ON suggestions (tenant_id, post_id, decision, rank_order);
CREATE INDEX IF NOT EXISTS idx_suggestions_image_id ON suggestions (image_id);

CREATE TABLE IF NOT EXISTS reviews (
  suggestion_id uuid PRIMARY KEY REFERENCES suggestions(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('approve', 'reject')),
  reviewer text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
