import { describe, expect, it } from "vitest";
import { loadTaxonomy } from "../../src/domain/taxonomy.js";
import { evaluateCandidate } from "../../src/domain/guard.js";
import { scoreCandidate } from "../../src/domain/scoring.js";

describe("mismatch guard and scoring", () => {
  const taxonomy = loadTaxonomy();

  it("scores similarity and confidence with 0.7 / 0.3 weighting", () => {
    expect(scoreCandidate(0.8, 0.9)).toBe(0.83);
  });

  it("accepts a matching high-confidence red fox candidate", () => {
    const result = evaluateCandidate({
      postIntent: { category: "animals", expectedSubjects: ["red_fox"] },
      image: {
        status: "tagged",
        category: "animals",
        canonicalSubject: "red_fox",
        subject: "red fox",
        confidence: 0.94
      },
      similarity: 0.82,
      minSimilarity: 0.55,
      minImageConfidence: 0.7,
      taxonomy
    });
    expect(result).toEqual({ decision: "accepted", reasons: [] });
  });

  it("rejects gray wolf for a red fox post even at 0.95 similarity with exact animal mismatch wording", () => {
    const result = evaluateCandidate({
      postIntent: { category: "animals", expectedSubjects: ["red_fox"] },
      image: {
        status: "tagged",
        category: "animals",
        canonicalSubject: "gray_wolf",
        subject: "gray wolf",
        confidence: 0.95
      },
      similarity: 0.95,
      minSimilarity: 0.55,
      minImageConfidence: 0.7,
      taxonomy
    });
    expect(result.decision).toBe("rejected");
    expect(result.reasons).toEqual([
      {
        code: "SUBJECT_MISMATCH",
        message: "Animal category mismatch: expected red fox, detected gray wolf"
      }
    ]);
  });

  it("collects all failing reasons without short-circuiting", () => {
    const result = evaluateCandidate({
      postIntent: { category: "animals", expectedSubjects: ["red_fox"] },
      image: {
        status: "flagged",
        category: "food",
        canonicalSubject: null,
        subject: " mystery dish ",
        confidence: 0.4
      },
      similarity: 0.2,
      minSimilarity: 0.55,
      minImageConfidence: 0.7,
      taxonomy
    });
    const codes = result.reasons.map((r) => r.code);
    expect(codes).toContain("LOW_IMAGE_CONFIDENCE");
    expect(codes).toContain("UNKNOWN_SUBJECT");
    expect(codes).toContain("CATEGORY_MISMATCH");
    expect(codes).toContain("SIMILARITY_BELOW_THRESHOLD");
  });

  it("enforces category equality and similarity when post mentions no taxonomy subject", () => {
    const crossCat = evaluateCandidate({
      postIntent: { category: "animals", expectedSubjects: [] },
      image: {
        status: "tagged",
        category: "plants",
        canonicalSubject: "fern",
        subject: "fern",
        confidence: 0.92
      },
      similarity: 0.85,
      minSimilarity: 0.55,
      minImageConfidence: 0.7,
      taxonomy
    });
    expect(crossCat.decision).toBe("rejected");
    expect(crossCat.reasons.map((r) => r.code)).toEqual(["CATEGORY_MISMATCH"]);
  });
});
