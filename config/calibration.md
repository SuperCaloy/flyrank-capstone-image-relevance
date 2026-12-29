# Calibration Notes

Date: 2026-12-29

## Initial Thresholds

- `MIN_SIMILARITY`: `0.55`
- `MIN_IMAGE_CONFIDENCE`: `0.70`
- `MATCH_TOP_K`: `10`

## Next Step

Run `npm run calibrate` after seeding with the live Gemini provider (`GEMINI_API_KEY` configured in `.env`) to sweep `MIN_SIMILARITY` (`0.35` to `0.75`, step `0.05`) and `MIN_IMAGE_CONFIDENCE` (`0.50` to `0.90`, step `0.05`) and record the winning pair here and in `.env.example`.
