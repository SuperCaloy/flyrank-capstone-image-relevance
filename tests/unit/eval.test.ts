import { describe, expect, it } from "vitest";
import { selectCalibrationPoint, summarizeEval } from "../../src/domain/eval.js";

describe("eval summary and calibration selection", () => {
  it("computes top-1 precision and no-match accuracy accurately", () => {
    const summary = summarizeEval([
      {
        slug: "fox-1",
        expectedImageFile: "red-fox-01.jpg",
        expectedSubjectSlug: "red_fox",
        outcome: "matched",
        topImageFile: "red-fox-02.jpg",
        topSubjectSlug: "red_fox",
        reasons: []
      },
      {
        slug: "wolf-1",
        expectedImageFile: "gray-wolf-01.jpg",
        expectedSubjectSlug: "gray_wolf",
        outcome: "no_confident_match",
        topImageFile: null,
        topSubjectSlug: null,
        reasons: ["low similarity"]
      },
      {
        slug: "tech-1",
        expectedImageFile: null,
        outcome: "no_confident_match",
        topImageFile: null,
        reasons: ["Category mismatch"]
      },
      {
        slug: "fin-1",
        expectedImageFile: null,
        outcome: "matched",
        topImageFile: "pizza-01.jpg",
        reasons: []
      }
    ]);

    expect(summary.labeledTotal).toBe(2);
    expect(summary.top1ExactCorrect).toBe(0);
    expect(summary.top1SubjectCorrect).toBe(1);
    expect(summary.top1Precision).toBe(0.5);
    expect(summary.noMatchTotal).toBe(2);
    expect(summary.noMatchCorrect).toBe(1);
    expect(summary.noMatchAccuracy).toBe(0.5);
  });

  it("picks highest no-match accuracy, then top-1 precision, then highest similarity threshold", () => {
    const best = selectCalibrationPoint([
      { minSimilarity: 0.45, minImageConfidence: 0.65, top1Precision: 1.0, noMatchAccuracy: 0.5 },
      { minSimilarity: 0.55, minImageConfidence: 0.7, top1Precision: 0.9, noMatchAccuracy: 1.0 },
      { minSimilarity: 0.6, minImageConfidence: 0.7, top1Precision: 0.9, noMatchAccuracy: 1.0 }
    ]);
    expect(best).toEqual({
      minSimilarity: 0.6,
      minImageConfidence: 0.7,
      top1Precision: 0.9,
      noMatchAccuracy: 1.0
    });
  });
});
