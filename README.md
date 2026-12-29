# AI Image Understanding & Content Matching Engine

Backend service that ingests a ~50-image licensed corpus, extracts schema-validated vision tags and semantic embeddings via background batch jobs, ranks matching images for blog posts by meaning, and enforces a deterministic mismatch guard that refuses wrong pairings with human-readable explanations.

## Architecture (WIP)

```text
HTTP Layer (Express + Zod + X-Tenant-Id)
  -> Services (batch, tagging, embedding, post, matching, review)
  -> Pure Domain (taxonomy, tag schema, post intent, cost/budget, guard, scoring)
  -> Repositories (PostgreSQL 16 + pgvector) | AiProvider (Gemini / Fake) | Worker (SKIP LOCKED)
```

Full setup, evaluation results, and limitations will be completed in Phase 4.
