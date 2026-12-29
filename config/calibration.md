# Calibration Notes

Date: 2026-12-29

## Active Thresholds

- `MIN_SIMILARITY`: `0.55` (conservative default)
- `MIN_IMAGE_CONFIDENCE`: `0.70`
- `MATCH_TOP_K`: `10`

## Live Gemini Calibration Sweep

Executed `docker compose exec -T api npm run calibrate` against live `gemini-3.5-flash-lite` + `gemini-embedding-001` embeddings (50 corpus images, 12 eval posts):

```text
Recommended calibration point: {"minSimilarity":0.75,"minImageConfidence":0.5,"top1Precision":0.8,"noMatchAccuracy":1}
```

Observation: With real Gemini `SEMANTIC_SIMILARITY` embeddings, even raising `MIN_SIMILARITY` from `0.55` to `0.75` preserves `80.0%` Top-1 precision (8/10) and `100.0%` No-match accuracy (2/2). Notably, the unrelated software post scored `0.71376` similarity against `skyscraper.jpg` and the wolf-on-fox-post scored `0.75015`, proving why deterministic category and subject guard checks remain essential alongside similarity thresholds.
