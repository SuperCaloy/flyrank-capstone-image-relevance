# Build Log (AI-Assisted Development)

Honest log of where AI helped, where issues occurred, and what was changed.

## 2026-12-29: Phase 1 Start

- **Where AI helped:** Reviewed the 11-page capstone brief, designed the layered architecture with lightweight tenant isolation (`X-Tenant-Id`), drafted the one-page design doc (`DESIGN.md`), and scaffolded TypeScript, Vitest, Express 5, Zod config, and redacting JSON logger.
- **Adjustments made:** Upgraded the initial single-tenant draft plan to include a `tenants` table and `tenant_id` scoping on all tenant-owned entities so Shared Requirement #4 (isolated tenants) is directly satisfied while defaulting to `default` for simple evaluator probes. Also ensured `SEMANTIC_SIMILARITY` task type is planned for Gemini embeddings as recommended in the brief.
- **Docker check:** Docker Desktop was initially stopped on the host machine; launched it in the background while building pure domain modules and unit tests.
