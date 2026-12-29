# Requirements

Core product requirements derived from the FlyRank AI Image Understanding & Content Matching Engine capstone brief:

1. Schema-validated vision metadata (`subject`, `category`, `attributes`, `caption`, `confidence`). Invalid responses are retried or flagged, never silently accepted.
2. Low-confidence and unknown-subject classifications are flagged and excluded from matching.
3. Asynchronous background batch jobs with retries, stage dependencies, progress tracking, lease recovery, and dead-letter failure alerts.
4. Per-call AI cost tracking (estimated and billed USD) with a budget guard checked before every provider call.
5. Semantic matching via stored vector embeddings (`pgvector` HNSW cosine similarity) supporting equivalent concepts (for example "red fox" matching "Vulpes vulpes").
6. Deterministic mismatch guard combining confidence, taxonomy subject matching, category matching, and similarity thresholds. Wrong pairings are rejected with human-readable explanations (wolf on a red-fox post is rejected).
7. Safe fallback returning `no_confident_match` with structured reasons when no candidate clears the bar.
8. Relational 3NF database schema with migrations, required indexes, and lightweight tenant isolation (`X-Tenant-Id`, default `default`).
9. Validated REST API with idempotent human-in-the-loop review (`approve` / `reject` / inspect reasons).
10. Labeled evaluation dataset (12 posts: 10 labeled, 2 no-match) measuring top-1 precision and no-match accuracy, matching README output.
11. Complete submission pack: `README.md`, `capstone.yaml`, `EVIDENCE.md`, `BUILDLOG.md`, `.env.example`, MIT `LICENSE`.
