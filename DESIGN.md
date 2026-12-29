# Design Document: AI Image Understanding & Content Matching Engine

Date: 2026-12-29

## Problem

Blog teams need relevant, accurately paired images for articles without manually browsing libraries or risking embarrassing mismatches. Naive vector similarity search can pair look-alike subjects (such as a gray wolf for a red-fox post) or force a poor image when nothing fits. This service produces validated vision tags, semantic embeddings, and a deterministic mismatch guard that suggests confident matches and safely refuses uncertain or wrong ones with clear explanations.

## Data Model (3NF + Tenant Isolation)

PostgreSQL 16 with `pgvector`:

- `tenants`: `id` PK (`'default'` seeded), `name`, `created_at`.
- `images`: per-tenant corpus record (`sha256`, `file_name`, `source_url` unique per tenant, license/attribution, `status`).
- `image_metadata`: validated vision tags (`subject`, `canonical_subject`, `category`, `attributes`, `caption`, `confidence`, `flag_reason`, `raw_response`).
- `image_embeddings` & `post_embeddings`: `vector(768)` with HNSW cosine indexes, `model`, `dimensions`.
- `posts`: per-tenant blog post (`slug` unique per tenant, `title`, `body`, `category`).
- `batch_runs` & `job_items`: Postgres queue (`FOR UPDATE SKIP LOCKED`) with stage dependencies (`tag_image` -> `embed_image`), retries, lease recovery, and dead-letter alerts.
- `ai_calls`: immutable per-attempt cost ledger attributed to tenant, batch, job item, model, operation, tokens, estimated USD, billed USD, and status.
- `match_runs`, `suggestions`, `reviews`: ranked/forced matching runs, accepted/rejected candidates with structured JSON reasons, and idempotent approve/reject decisions (PK on `suggestion_id`).

## API Surface

- `GET /health`
- `POST /api/images/batch`, `GET /api/images/batch/:id`
- `GET /api/images`, `GET /api/images/:id`
- `POST /api/posts`, `GET /api/posts`, `GET /api/posts/:id`
- `GET /api/posts/:id/images`, `POST /api/posts/:id/images/check`
- `GET /api/suggestions`, `GET /api/suggestions/:id`, `POST /api/suggestions/:id/review`
- `GET /api/costs`

## Layer Sketch

`HTTP (Express + Zod + X-Tenant-Id)` -> `Services` -> `Pure Domain (guard, taxonomy, schema, cost)` -> `Repositories (pg)` / `AiProvider (Gemini | Fake)` / `Worker (SKIP LOCKED)`.

## Key Architectural Decisions

- **2026-12-29: Node 22 + TypeScript + Express 5 + Zod + pgvector.** Matches installed local toolchain and the capstone brief's first-listed stack with one language across API, worker, scripts, and tests.
- **2026-12-29: Postgres queue instead of Redis/BullMQ.** Keeps the stack minimal (one database container) while providing real async retries, lease recovery, dependencies, and transactional claim safety.
- **2026-12-29: Lightweight tenant isolation via `X-Tenant-Id` (default `'default'`).** Satisfies Shared Requirement #4 cleanly while allowing zero-auth evaluator probes against the default tenant.
- **2026-12-29: Gitignore `notes/` and reference PDF.** Keeps the public capstone repository focused on product code, docs, and required submission files.

## Explicit Non-Goal

No frontend web application, no multi-model benchmarking, no user OAuth/JWT login system, and no automated image generation in this core build.
