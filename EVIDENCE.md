# Evidence Log

One observed proof per requirement checkbox from the capstone brief.

Last offline test run: `2026-12-29` (`node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json`, `node node_modules/typescript/bin/tsc -p tsconfig.json`, `node node_modules/vitest/vitest.mjs run tests/unit tests/integration/health.test.ts`): **18 passed (18), 49 passed (49)**.

Live PostgreSQL integration tests (`tests/integration/migrations.test.ts`, `queue.test.ts`, `seed.test.ts`) and live Gemini API probe transcripts (`npm run seed`, `npm run eval`, `npm run probes`) remain pending until Docker Desktop is started and `GEMINI_API_KEY` is configured in `.env`.

## Section 6 Requirements

- [x] 1. Vision model produces structured output validated against a schema; invalid responses are never trusted.
  - Verified by `tests/unit/tag-schema.test.ts` (4 tests) and `tests/unit/tagging-service.test.ts` (`retries INVALID_MODEL_OUTPUT and never stores malformed JSON`).
- [x] 2. Low-confidence classifications are flagged instead of accepted.
  - Verified by `tests/unit/tag-schema.test.ts` (`flags low-confidence valid output instead of accepting it`), `tests/unit/tagging-service.test.ts` (`flags low-confidence images and skips tagging acceptance`), and `tests/unit/api-e2e.test.ts` (asserts `flagged.length >= 2` across 50 corpus images).
- [x] 3. Images are processed through a batch background job with retries.
  - Verified by `tests/unit/queue-logic.test.ts` (`caps exponential retry backoff at 30 seconds`, `emits structured BATCH_FAILURE alert when retries are exhausted`) and `tests/unit/api-e2e.test.ts` (`POST /api/images/batch` returns `202`, duplicate returns `200`). Postgres `SKIP LOCKED` test ready in `tests/integration/queue.test.ts` (pending Docker).
- [x] 4. Vision and embedding costs are tracked per call.
  - Verified by `tests/unit/cost.test.ts` (5 tests), `tests/unit/costs-api.test.ts` (2 tests), and `tests/unit/api-e2e.test.ts` (`costsRes.body.calls === 50 + 48 + 12`, `totalBilledUsd === 0`, `totalEstimatedUsd > 0`).
- [x] 5. Image and post embeddings are stored; posts return ranked image suggestions.
  - Verified by `tests/unit/embedding-service.test.ts` (2 tests), `tests/unit/matching-service.test.ts` (3 tests), and `tests/unit/api-e2e.test.ts`.
- [x] 6. Semantic matching works for equivalent concepts ("red fox" matches "Vulpes vulpes").
  - Verified by `tests/unit/taxonomy.test.ts` (`resolves Vulpes vulpes and common names to red_fox`), `tests/unit/gemini-provider.test.ts` (`produces semantically clustered deterministic vectors in FakeAiProvider`, `taskType: "SEMANTIC_SIMILARITY"`), and `tests/unit/api-e2e.test.ts` (`eval-red-fox-vulpes` matched `red_fox`).
- [x] 7. Mismatch guard rejects incorrect recommendations (wolf-on-a-fox-post provably fails).
  - Verified by `tests/unit/guard.test.ts` (`rejects gray wolf for a red fox post even at 0.95 similarity with exact animal mismatch wording`), `tests/unit/matching-service.test.ts`, and `tests/unit/api-e2e.test.ts` (forced `gray-wolf-01.jpg` on fox post returns `decision: "rejected"`).
- [x] 8. Rejections include a human-readable explanation.
  - Verified message: `"Animal category mismatch: expected red fox, detected gray wolf"` in `tests/unit/guard.test.ts`, `tests/unit/matching-service.test.ts`, and `tests/unit/api-e2e.test.ts`.
- [x] 9. When no image clears the bar, the system answers "no confident match" with reasons.
  - Verified by `tests/unit/matching-service.test.ts` (`returns no_confident_match with reasons when nothing clears the guard`) and `tests/unit/api-e2e.test.ts` (both unrelated tech and finance eval posts returned `no_confident_match` with non-empty reasons).
- [x] 10. Database models for images, tags, embeddings, posts, suggestions, approvals/rejections with required indexes.
  - Defined in `migrations/001_core.sql`, `migrations/002_jobs_costs.sql`, and `migrations/003_matching_reviews.sql` with HNSW vector indexes and tenant composite indexes. Live Postgres check ready in `tests/integration/migrations.test.ts` (pending Docker).
- [x] 11. API endpoints validated; review workflow (approve / reject / inspect why) exists.
  - Verified by `tests/unit/review-service.test.ts` (2 tests), `tests/unit/costs-api.test.ts` (2 tests), `tests/integration/health.test.ts` (3 tests), and `tests/unit/api-e2e.test.ts` (approve `201`, replay `200`, conflict `409`, bad post `400`, duplicate slug `409`).
- [x] 12. Small labeled evaluation dataset measures top-1 precision; number is in README.
  - 12-post dataset in `eval/posts.json` (10 labeled, 2 no-match) verified by `tests/unit/eval.test.ts`, `tests/unit/submission-pack.test.ts`, and `tests/unit/api-e2e.test.ts` (offline `FakeAiProvider`: 100.0% top-1 precision, 100.0% no-match accuracy, recorded in `README.md`). Live Gemini eval pending Docker + `GEMINI_API_KEY`.
- [x] 13. README with architecture explanation and diagram; required files from Section 11 present.
  - Verified by `tests/unit/submission-pack.test.ts` (checks `README.md`, `capstone.yaml`, `EVIDENCE.md`, `BUILDLOG.md`, `.env.example`, `LICENSE`, `Dockerfile`, `docker-compose.yml`).

## Section 13 Layer 2 Acceptance Probes

- [x] PROBE 1 (offline E2E verified; live pending Docker + Gemini): 50 corpus images processed, `flagged.length >= 2` (`tests/unit/api-e2e.test.ts`).
- [x] PROBE 2 (offline E2E verified; live pending Docker + Gemini): red fox post ranks `red_fox` first (`tests/unit/api-e2e.test.ts`).
- [x] PROBE 3 (offline E2E verified; live pending Docker + Gemini): forced `gray-wolf-01.jpg` on fox post returns `rejected` with `"Animal category mismatch: expected red fox, detected gray wolf"`.
- [x] PROBE 4 (offline E2E verified; live pending Docker + Gemini): tech and finance no-match posts return `no_confident_match` with reasons.
- [x] PROBE 5 (offline E2E verified; live pending Docker + Gemini): `summarizeEval` returned 100.0% (10/10) matching `README.md`.
- [x] PROBE 6 (offline E2E verified; live pending Docker + Gemini): `GET /api/costs` returned `calls: 110` (50 vision + 48 tagged image embeddings + 12 post embeddings), `billedUsd: 0`.

## Section 13 Shared Requirements

- [x] 1. Layered architecture: `src/http/`, `src/services/`, `src/domain/`, `src/data/`, `src/ai/`, `src/jobs/`.
- [x] 2. Validation at the boundary: strict Zod schemas in `src/config.ts` and `src/http/schemas.ts`, error handler in `src/http/error-handler.ts`.
- [x] 3. Background job with retries and failure alert: `src/jobs/worker-loop.ts` emits `event: "batch_item_dead", alert: "BATCH_FAILURE"`.
- [x] 4. Real persistence (migrations, indexes, isolated tenants): SQL migrations + `tenants` table + `X-Tenant-Id` scoping verified in `tests/unit/api-e2e.test.ts` (Postgres integration ready in `tests/integration/migrations.test.ts`).
- [x] 5. Idempotency: active batch dedupe (`200`), sha256 image uniqueness, review replay (`200`), idempotent `scripts/seed.ts`.
- [x] 6. Secrets clean: `.env` gitignored before first commit, `src/logger.ts` deep-redacts sensitive keys (`tests/unit/logger.test.ts`), `src/config.ts` never prints secret values (`tests/unit/config.test.ts`).
- [x] 7. Cost tracked per call with budget guard: `checkBudget` denies calls before provider invocation (`tests/unit/tagging-service.test.ts`).
