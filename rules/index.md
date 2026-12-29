# Project Rules Index

## Project Commands
- install: `npm install` | dev: `npm run dev` | test: `npm test` | typecheck: `npm run typecheck` | build: `npm run build`
- migrate: `npm run migrate` | seed: `npm run seed` | eval: `npm run eval` | probes: `npm run probes`

## Known Pitfalls
- Never log or print `GEMINI_API_KEY`, `DATABASE_URL`, or raw `.env` contents; pass all logs through `src/logger.ts`.
- Never place SQL or AI SDK calls inside `src/http/`; keep HTTP, services, pure domain, and repositories strictly separated.
- Always filter database queries and inserts by `tenant_id` (default `'default'`).
- Use `;` instead of `&&` in Windows PowerShell 5.1.

## Routing Table
| Rule File | Load When |
| :--- | :--- |
| rules/backend.md | Editing HTTP routes, services, domain logic, repositories, migrations, or worker jobs |
