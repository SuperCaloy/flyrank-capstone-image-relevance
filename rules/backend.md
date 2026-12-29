# Backend Rules

- Strict TypeScript with `noUncheckedIndexedAccess` and Zod validation at every external boundary (HTTP params, query, body, env, and vision model output).
- Pure domain modules under `src/domain/` perform zero IO and are tested with fast unit tests.
- All database schema changes go through numbered SQL files in `migrations/` (`001_...`, `002_...`, `003_...`).
- Embedding writes and similarity lookups must match both `model` and `dimensions` (`EMBEDDING_DIMENSIONS=768`).
- Every provider call attempt (including invalid output, rate limit, error, and budget denial) writes one row to `ai_calls`.
- Tests use `FakeAiProvider` offline; never call the live Gemini API in automated unit or integration tests.
