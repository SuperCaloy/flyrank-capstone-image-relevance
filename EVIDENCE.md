# Evidence Log

One real observed proof per requirement checkbox from the capstone brief.

Verified on `2026-12-29` against live **PostgreSQL 16 + `pgvector`**, full **Docker Compose** (`db`, `api`, `worker`), and live **Google Gemini free tier** (`gemini-3.5-flash-lite` + `gemini-embedding-001`).

## Key Live Outputs

### Migrations (Idempotent)

```text
{"timestamp":"2026-12-29T05:55:04.639Z","level":"info","event":"migrations_complete","applied":["001_core.sql","002_jobs_costs.sql","003_matching_reviews.sql"]}
{"timestamp":"2026-12-29T05:55:05.049Z","level":"info","event":"migrations_complete","applied":[]}
```

### Live Seed (50 Images + 12 Posts, Zero Failures)

```json
{
  "images": { "total": 50, "tagged": 38, "flagged": 12, "failed": 0 },
  "posts": { "total": 12, "embedded": 12, "pending": 0 },
  "cost": { "totalEstimatedUsd": 0.0092916, "totalBilledUsd": 0, "calls": 182 }
}
```

### Live Retry & Dead-Letter Alert (Observed on First Unpaced Free-Tier Burst)

```text
{"timestamp":"2026-12-29T05:58:51.902Z","level":"warn","event":"batch_item_retry_scheduled","tenantId":"default","batchRunId":"920286ec-8537-4dc7-8dc5-c7ed9ddcd1f1","jobItemId":"6b700edc-b51a-4a97-8e6f-a37a87bb57cc","stage":"tag_image","attempt":1,"delayMs":2000,"errorCode":"RATE_LIMITED"}
{"timestamp":"2026-12-29T05:59:42.107Z","level":"error","event":"batch_item_dead","alert":"BATCH_FAILURE","tenantId":"default","batchRunId":"920286ec-8537-4dc7-8dc5-c7ed9ddcd1f1","jobItemId":"52ad8a7f-33d2-48b0-90ae-36d46f68dd0e","stage":"tag_image","attempts":3,"lastError":"RATE_LIMITED"}
```

### Live Eval (`docker compose exec -T api npm run eval`)

```text
Recommended calibration point: {"minSimilarity":0.75,"minImageConfidence":0.5,"top1Precision":0.8,"noMatchAccuracy":1}

Top-1 precision: 80.0% (8/10) | Exact file: 3/10 | No-match accuracy: 100.0% (2/2)
- eval-red-fox-plain: outcome=matched expected=red_fox top=red-fox-01.jpg (red_fox)
- eval-red-fox-vulpes: outcome=matched expected=red_fox top=red-fox-01.jpg (red_fox)
- eval-gray-wolf: outcome=matched expected=gray_wolf top=gray-wolf-05.jpg (gray_wolf)
- eval-domestic-dog: outcome=matched expected=domestic_dog top=domestic-dog-01.jpg (domestic_dog)
- eval-brown-bear: outcome=matched expected=brown_bear top=brown-bear-02.jpg (brown_bear)
- eval-white-tailed-deer: outcome=matched expected=white_tailed_deer top=deer-ambiguous.jpg (white_tailed_deer)
- eval-sunflower: outcome=matched expected=sunflower top=sunflower-01.jpg (sunflower)
- eval-snowy-mountain: outcome=no_confident_match expected=snowy_mountain top=none (-)
- eval-neapolitan-pizza: outcome=matched expected=neapolitan_pizza top=pizza-02.jpg (neapolitan_pizza)
- eval-gothic-cathedral: outcome=no_confident_match expected=gothic_cathedral top=none (-)
- eval-no-match-software: outcome=no_confident_match expected=NO_MATCH top=none (-)
- eval-no-match-finance: outcome=no_confident_match expected=NO_MATCH top=none (-)
```

### Live HTTP Transcripts (Red Fox, Vulpes vulpes, Forced Wolf, No-Match, Review, Costs)

```json
{
  "foxMatch": {
    "outcome": "matched",
    "top": {
      "suggestionId": "885b5ba8-8de6-426e-a542-a8eb43c9aea7",
      "rankOrder": 1,
      "similarity": 0.85707,
      "confidence": 0.99,
      "finalScore": 0.8969,
      "decision": "accepted",
      "reasons": [],
      "image": {
        "fileName": "red-fox-01.jpg",
        "subject": "red fox",
        "canonicalSubject": "red_fox",
        "category": "animals",
        "caption": "A close up portrait of a red fox with snow on its face and fur during winter."
      }
    },
    "rejectedCount": 5
  },
  "vulpMatch": {
    "outcome": "matched",
    "top": {
      "similarity": 0.8376,
      "confidence": 0.99,
      "finalScore": 0.8833,
      "decision": "accepted",
      "image": { "fileName": "red-fox-01.jpg", "canonicalSubject": "red_fox" }
    }
  },
  "forcedWolf": {
    "decision": "rejected",
    "accepted": false,
    "fileName": "gray-wolf-01.jpg",
    "subject": "Wolf",
    "similarity": 0.75015,
    "confidence": 0.99,
    "finalScore": 0.8221,
    "reasons": [
      {
        "code": "SUBJECT_MISMATCH",
        "message": "Animal category mismatch: expected red fox, detected gray wolf"
      }
    ],
    "message": "Animal category mismatch: expected red fox, detected gray wolf"
  },
  "noMatch": {
    "code": "NO_CONFIDENT_MATCH",
    "message": "No confident match. Best candidate (Skyscraper): Category mismatch: expected technology, detected architecture.",
    "considered": 10,
    "bestCandidate": {
      "fileName": "skyscraper.jpg",
      "subject": "Skyscraper",
      "similarity": 0.71376,
      "confidence": 0.98,
      "reasons": [
        {
          "code": "CATEGORY_MISMATCH",
          "message": "Category mismatch: expected technology, detected architecture"
        }
      ]
    }
  },
  "review": {
    "createStatus": 201,
    "replayStatus": 200,
    "conflictStatus": 409,
    "conflictCode": "REVIEW_CONFLICT",
    "action": "approve"
  },
  "costs": {
    "totalEstimatedUsd": 0.0092916,
    "totalBilledUsd": 0,
    "calls": 182,
    "byModel": [
      { "model": "gemini-3.5-flash-lite", "calls": 132, "estimatedUsd": 0.0089418, "billedUsd": 0 },
      { "model": "gemini-embedding-001", "calls": 50, "estimatedUsd": 0.0003498, "billedUsd": 0 }
    ],
    "budget": { "dailyBudgetUsd": 1, "spentTodayUsd": 0.0092916, "remainingUsd": 0.9907084 }
  }
}
```

## Section 6 Requirements

- [x] 1. Vision model produces structured output validated against a schema; invalid responses are never trusted. (`tests/unit/tag-schema.test.ts`, `tests/unit/tagging-service.test.ts`, live `gemini-3.5-flash-lite` structured output)
- [x] 2. Low-confidence classifications are flagged instead of accepted. (`tests/unit/tag-schema.test.ts`, `tests/unit/tagging-service.test.ts`, live seed: 12 flagged images excluded from matching)
- [x] 3. Images are processed through a batch background job with retries. (`tests/integration/queue.test.ts`, live retry and `BATCH_FAILURE` logs above)
- [x] 4. Vision and embedding costs are tracked per call. (`tests/unit/cost.test.ts`, `tests/unit/costs-api.test.ts`, live `GET /api/costs`: 182 calls, `$0.0092916` estimated, `$0` billed)
- [x] 5. Image and post embeddings are stored; posts return ranked image suggestions. (`tests/integration/seed.test.ts`, live `eval-red-fox-plain` match above)
- [x] 6. Semantic matching works for equivalent concepts ("red fox" matches "Vulpes vulpes"). (`eval-red-fox-vulpes` -> `red-fox-01.jpg`, similarity `0.8376`)
- [x] 7. Mismatch guard rejects incorrect recommendations (wolf-on-a-fox-post provably fails). (`forcedWolf` rejected even at `0.75015` similarity)
- [x] 8. Rejections include a human-readable explanation. (`"Animal category mismatch: expected red fox, detected gray wolf"`)
- [x] 9. When no image clears the bar, the system answers "no confident match" with reasons. (`noMatch` transcript above, 2/2 no-match eval accuracy)
- [x] 10. Database models for images, tags, embeddings, posts, suggestions, approvals/rejections with required indexes. (`tests/integration/migrations.test.ts`, idempotent migration output above)
- [x] 11. API endpoints validated; review workflow (approve / reject / inspect why) exists. (`tests/unit/review-service.test.ts`, live review `201 / 200 / 409` transcript above)
- [x] 12. Small labeled evaluation dataset measures top-1 precision; number is in README. (`80.0%` Top-1 precision, `100.0%` No-match accuracy in both `eval` output and `README.md`)
- [x] 13. README with architecture explanation and diagram; required files from Section 11 present. (`tests/unit/submission-pack.test.ts`)

## Section 13 Layer 2 Acceptance Probes

Exact live output from `docker compose exec -T api npm run probes`:

```text
PASS PROBE 1: total=50 tagged=38 flagged=12
PASS PROBE 2: outcome=matched top=red-fox-01.jpg
PASS PROBE 3: decision=rejected message="Animal category mismatch: expected red fox, detected gray wolf"
PASS PROBE 4: outcome=no_confident_match message="No confident match. Best candidate (Skyscraper): Category mismatch: expected technology, detected architecture."
PASS PROBE 5: precision=80.0% (8/10) noMatch=100.0%
PASS PROBE 6: calls=182 estimatedUsd=0.0092916 billedUsd=0
```

Full automated test suite inside Docker against isolated `image_relevance_test` (`docker compose exec -T api npm test`), followed by `docker compose exec -T api npm run probes` proving the live seeded `image_relevance` database remains untouched:

```text
 Test Files  23 passed (23)
      Tests  59 passed (59)
```

Internal zero-build viewer check:

```text
ROOT_STATUS=200 TYPE=text/html; charset=utf-8
IMG_STATUS=200 TYPE=image/jpeg
```

- [x] PROBE 1: `total=50 tagged=38 flagged=12`
- [x] PROBE 2: `outcome=matched top=red-fox-01.jpg`
- [x] PROBE 3: `decision=rejected message="Animal category mismatch: expected red fox, detected gray wolf"`
- [x] PROBE 4: `outcome=no_confident_match message="No confident match. Best candidate (Skyscraper): Category mismatch: expected technology, detected architecture."`
- [x] PROBE 5: `precision=80.0% (8/10) noMatch=100.0%` matching `README.md`
- [x] PROBE 6: `calls=182 estimatedUsd=0.0092916 billedUsd=0`

## Section 13 Shared Requirements

- [x] 1. Layered architecture: `src/http/`, `src/services/`, `src/domain/`, `src/data/`, `src/ai/`, `src/jobs/`.
- [x] 2. Validation at the boundary: strict Zod schemas + centralized error handler returning clean `4xx`.
- [x] 3. Background job with retries and failure alert: `SKIP LOCKED` queue + exponential backoff + `BATCH_FAILURE` structured log.
- [x] 4. Real persistence: 3 numbered SQL migrations, HNSW vector indexes, tenant isolation (`X-Tenant-Id`, default `'default'`).
- [x] 5. Idempotency: active batch dedupe (`200`), SHA-256 unique images, idempotent review replay (`200`), idempotent `runSeed` (`tests/integration/seed.test.ts`).
- [x] 6. Secrets clean: `.env` gitignored, `src/logger.ts` deep-redacts secret keys, `src/config.ts` never prints values.
- [x] 7. Cost tracked per call with budget guard: `checkBudget` denies calls before provider invocation (`tests/unit/tagging-service.test.ts`).
