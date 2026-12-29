export function scoreCandidate(similarity: number, confidence: number): number {
  return Math.round((0.7 * similarity + 0.3 * confidence) * 10000) / 10000;
}
