# Design Notes

## Layer Architecture

- `src/http/`: Express 5 app, Zod request validation, `X-Tenant-Id` middleware, centralized error handler. No SQL or AI SDK imports.
- `src/services/`: Orchestration for batches, tagging, embeddings, posts, matching, and reviews.
- `src/domain/`: Pure zero-IO logic: taxonomy resolution, vision tag schema, post intent detection, scoring, mismatch guard, cost/budget math, eval math, typed errors.
- `src/data/`: PostgreSQL pool and repositories owning all SQL queries, strictly scoped by `tenant_id`.
- `src/ai/`: `AiProvider` interface, Gemini adapter (`@google/genai` with `SEMANTIC_SIMILARITY`), and deterministic `FakeAiProvider`.
- `src/jobs/`: Postgres `FOR UPDATE SKIP LOCKED` queue, retry backoff, lease recovery, dead-letter alerts, and worker handlers.

## Data Flow

1. `POST /api/images/batch` creates a `batch_runs` row (deduped per tenant when an `image_ingest` run is active) plus dependent `tag_image` -> `embed_image` `job_items`.
2. Worker claims items, runs budget guard, calls `AiProvider`, records every attempt in `ai_calls`, validates tags with Zod, stores `image_metadata`, flags low-confidence or unknown subjects (skipping `embed_image`), or stores `image_embeddings`.
3. `POST /api/posts` creates a post and enqueues `embed_post`; worker stores `post_embeddings`.
4. `GET /api/posts/:id/images` retrieves top-K `tagged` images by `pgvector` cosine distance, scores each candidate, runs the pure mismatch guard, persists `match_runs` + `suggestions`, and returns either ranked accepted suggestions or `no_confident_match` with reasons.
5. `POST /api/posts/:id/images/check` runs the same guard against a forced candidate image.
6. `POST /api/suggestions/:id/review` records an idempotent approve/reject decision.
