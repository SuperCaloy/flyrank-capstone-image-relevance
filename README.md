# AI Image Understanding & Content Matching Engine

A production-minded backend service that ingests a 50-image licensed Unsplash corpus, generates schema-validated vision tags and semantic embeddings via asynchronous batch jobs, ranks relevant images for blog posts by meaning (not keywords), and enforces a deterministic **mismatch guard** that refuses wrong pairings with human-readable explanations.

- A blog post about red foxes (or *Vulpes vulpes*) surfaces a red-fox photo.
- A gray wolf candidate forced onto a red-fox post is rejected with: `Animal category mismatch: expected red fox, detected gray wolf`.
- A post with no suitable image returns `no_confident_match` with structured reasons.
- Low-confidence and unknown-subject classifications are flagged, never silently accepted.

## Architecture

```text
+--------------------------------------------------------------------------+
| HTTP Layer (src/http/)                                                   |
|   Express 5 + strict Zod validation + X-Tenant-Id (default: "default")   |
+------------------------------------+-------------------------------------+
                                     |
+------------------------------------v-------------------------------------+
| Service Layer (src/services/)                                            |
|   batch | tagging | embedding | post | matching | review                 |
+----------------------+-------------------------------+-------------------+
                       |                               |
+----------------------v---------------+  +------------v-------------------+
| Pure Domain (src/domain/, zero IO)   |  | AI & Jobs                      |
|   taxonomy | tag-schema | cost       |  |   src/ai/ (Gemini | Fake)      |
|   post-intent | scoring | guard      |  |   src/jobs/ (SKIP LOCKED)      |
+--------------------------------------+  +------------+-------------------+
                                                       |
+------------------------------------------------------v-------------------+
| Data Layer (src/data/) -> PostgreSQL 16 + pgvector (HNSW cosine index)   |
|   tenants | images | image_metadata | image_embeddings | posts |         |
|   post_embeddings | batch_runs | job_items | ai_calls |                  |
|   match_runs | suggestions | reviews                                     |
+--------------------------------------------------------------------------+
```

Two parallel embedding streams meet at `GET /api/posts/:id/images`:

1. `Images -> (batch job) -> Vision Model -> Zod Schema -> image_metadata -> embed(caption) -> image_embeddings`
2. `Posts -> embed(title + body) -> post_embeddings`
3. `GET /api/posts/:id/images -> pgvector cosine top-K -> scoring -> Mismatch Guard -> ranked suggestions OR no_confident_match`

## Quick Start (Clean Machine)

1. Copy `.env.example` to `.env` (leave `AI_PROVIDER=fake` for offline testing, or set `AI_PROVIDER=gemini` and add a free Google AI Studio `GEMINI_API_KEY`).
2. Start PostgreSQL 16 + `pgvector`, API server, and background worker:
   ```bash
   docker compose up --build -d
   ```
3. Seed the 50 corpus images and 12 evaluation posts (idempotent):
   ```bash
   docker compose exec api npm run seed
   ```
4. Calibrate thresholds, evaluate top-1 precision, and run all 6 acceptance probes:
   ```bash
   docker compose exec api npm run calibrate
   docker compose exec api npm run eval
   docker compose exec api npm run probes
   ```
5. Run automated tests:
   ```bash
   npm test
   ```

Note: On Windows, if the folder path contains `&`, invoke scripts with `npm run typecheck`, `npm run build`, and `npm test` (the scripts call `node node_modules/...` directly so they work reliably on Windows, Linux, and Docker).

## API Surface

All routes accept an optional `X-Tenant-Id` header (defaults to `default`; invalid format returns `400 INVALID_TENANT_ID`). Bad inputs always return clean `4xx` JSON errors (`{ error: { code, message, details? } }`).

| Method & Path | Purpose |
| :--- | :--- |
| `GET /health` | Liveness and PostgreSQL health check |
| `POST /api/images/batch` | Enqueue async `image_ingest` batch (`202` new, `200` active dedupe) |
| `GET /api/images/batch/:id` | Poll batch status, counts, and job items |
| `GET /api/images` | Filter images by `status`, `category`, `subject`, `limit`, `offset` |
| `GET /api/images/:id` | Inspect image metadata, embedding flag, recent AI calls, and suggestions |
| `POST /api/posts` | Create post and enqueue async `embed_post` job (`409` on duplicate slug) |
| `GET /api/posts` | List posts (optional `?slug=` lookup) |
| `GET /api/posts/:id` | Post detail, derived subject intent, and `embeddingStatus` |
| `GET /api/posts/:id/images` | Rank matching images through the mismatch guard or return `no_confident_match` |
| `POST /api/posts/:id/images/check` | Force-check a specific `imageId` against a post through the guard |
| `GET /api/suggestions` | List suggestions filtered by `postId`, `decision`, `reviewed` |
| `GET /api/suggestions/:id` | Inspect scores, guard reasons, metadata, thresholds, and review state |
| `POST /api/suggestions/:id/review` | Idempotent `approve` or `reject` (`201` created, `200` replay, `409` conflict) |
| `GET /api/costs` | Per-call cost totals, breakdowns by model/operation/day, and daily budget |

## Evaluation & Thresholds

Default thresholds (recalibrated via `npm run calibrate` on live Gemini embeddings):

| Setting | Default | Purpose |
| :--- | :--- | :--- |
| `MIN_SIMILARITY` | `0.55` | Minimum cosine similarity required to clear the guard |
| `MIN_IMAGE_CONFIDENCE` | `0.70` | Minimum vision confidence; lower values flag the image and skip embedding |
| `MATCH_TOP_K` | `10` | Nearest candidates fetched from `pgvector` before guard evaluation |

Measured results:

- **Offline E2E suite (`FakeAiProvider`, 50 corpus images, 12 eval posts):** Top-1 precision **100.0%** (10/10), No-match accuracy **100.0%** (2/2), verified in `tests/unit/api-e2e.test.ts`.
- **Live Gemini free-tier eval:** Pending Docker Desktop startup and `GEMINI_API_KEY` configuration in `.env`. Run `npm run seed`, `npm run calibrate`, `npm run eval`, and `npm run probes` to replace this line with live measured numbers.

## Limitations

- Reviewer identity in `POST /api/suggestions/:id/review` is a validated string (`reviewer`) without OAuth/JWT user authentication.
- Tenant isolation uses the `X-Tenant-Id` request header (defaulting to `'default'`) without signed tenant tokens or PostgreSQL row-level security.
- Taxonomy aliases (`config/taxonomy.json`) are English-only and bounded to 25 subjects across 5 categories.
- The corpus contains 50 licensed Unsplash images (3.98 MB total under `corpus/images/`).
- Gemini free-tier rate limits apply during live batch seeding; the worker retries HTTP 429/5xx errors with exponential backoff (capped at 30 seconds).
