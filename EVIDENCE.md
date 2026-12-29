# Evidence Log

One pasted proof per requirement checkbox from the capstone brief. Populated as each phase is verified.

## Section 6 Requirements

- [ ] 1. Vision model produces structured output validated against a schema; invalid responses are never trusted.
- [ ] 2. Low-confidence classifications are flagged instead of accepted.
- [ ] 3. Images are processed through a batch background job with retries.
- [ ] 4. Vision and embedding costs are tracked per call.
- [ ] 5. Image and post embeddings are stored; posts return ranked image suggestions.
- [ ] 6. Semantic matching works for equivalent concepts ("red fox" matches "Vulpes vulpes").
- [ ] 7. Mismatch guard rejects incorrect recommendations (wolf-on-a-fox-post provably fails).
- [ ] 8. Rejections include a human-readable explanation.
- [ ] 9. When no image clears the bar, the system answers "no confident match" with reasons.
- [ ] 10. Database models for images, tags, embeddings, posts, suggestions, approvals/rejections with required indexes.
- [ ] 11. API endpoints validated; review workflow (approve / reject / inspect why) exists.
- [ ] 12. Small labeled evaluation dataset measures top-1 precision; number is in README.
- [ ] 13. README with architecture explanation and diagram; required files from Section 11 present.

## Section 13 Layer 2 Acceptance Probes

- [ ] PROBE 1: Batch job tags every image with schema-valid tags; at least one low-confidence image flagged.
- [ ] PROBE 2: Red fox article ranks fox image first; wolf and dog rank clearly lower.
- [ ] PROBE 3: Forced wolf candidate for fox post is rejected with category-mismatch explanation.
- [ ] PROBE 4: No-match post returns "no confident match" with reasons.
- [ ] PROBE 5: Eval script reports top-1 precision matching README.
- [ ] PROBE 6: Cost log attributes every vision and embedding call.

## Section 13 Shared Requirements

- [ ] 1. Layered architecture (data / logic / HTTP separated).
- [ ] 2. Validation at the boundary (bad input returns clean 4xx, never 500).
- [ ] 3. Background job with retries and failure alert.
- [ ] 4. Real persistence (migrations, indexes, isolated tenants).
- [ ] 5. Idempotency where it matters.
- [ ] 6. Secrets clean (env only, never logged).
- [ ] 7. Cost tracked per call with budget guard.
