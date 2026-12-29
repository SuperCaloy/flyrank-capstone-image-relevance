# Tech Stack

- **Node.js 22**: Runtime for API, worker, scripts, and tests.
- **TypeScript 5 (strict)**: Static typing across all layers.
- **Express 5**: HTTP server and routing.
- **Zod 3**: Strict request, environment, and vision output schema validation.
- **PostgreSQL 16 + pgvector**: Relational persistence, HNSW cosine vector index, and `SKIP LOCKED` job queue.
- **pg**: Parameterized PostgreSQL client driver.
- **@google/genai**: Official Gemini SDK for structured vision output and `SEMANTIC_SIMILARITY` embeddings.
- **Vitest + Supertest**: Unit and HTTP/database integration testing.
- **Docker & Docker Compose**: Reproducible clean-machine stack (`db`, `api`, `worker`).
- **yaml**: YAML parser for validating `capstone.yaml`.
