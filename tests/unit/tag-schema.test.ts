import { describe, expect, it } from "vitest";
import { loadTaxonomy } from "../../src/domain/taxonomy.js";
import { parseTagResponse } from "../../src/domain/tag-schema.js";

describe("parseTagResponse", () => {
  const taxonomy = loadTaxonomy();

  it("accepts valid high-confidence JSON and resolves canonical subject", () => {
    const raw = JSON.stringify({
      subject: "Vulpes vulpes",
      category: "animals",
      attributes: ["orange fur", "wild", "forest"],
      caption: "A red fox standing alert in a snowy pine forest.",
      confidence: 0.94
    });

    const parsed = parseTagResponse(raw, taxonomy, 0.7);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.status).toBe("tagged");
      expect(parsed.canonicalSubject).toBe("red_fox");
      expect(parsed.flagReason).toBeNull();
    }
  });

  it("rejects malformed JSON, extra fields, and out-of-range confidence", () => {
    expect(parseTagResponse("not json", taxonomy, 0.7).ok).toBe(false);

    const extraField = parseTagResponse(
      JSON.stringify({
        subject: "red fox",
        category: "animals",
        attributes: ["orange fur", "forest"],
        caption: "A red fox standing in a forest.",
        confidence: 0.9,
        extra: true
      }),
      taxonomy,
      0.7
    );
    expect(extraField).toMatchObject({ ok: false, code: "INVALID_MODEL_OUTPUT" });

    const badConfidence = parseTagResponse(
      JSON.stringify({
        subject: "red fox",
        category: "animals",
        attributes: ["orange fur", "forest"],
        caption: "A red fox standing in a forest.",
        confidence: 1.5
      }),
      taxonomy,
      0.7
    );
    expect(badConfidence).toMatchObject({ ok: false, code: "INVALID_MODEL_OUTPUT" });
  });

  it("flags low-confidence valid output instead of accepting it", () => {
    const raw = JSON.stringify({
      subject: "red fox",
      category: "animals",
      attributes: ["blurry", "orange"],
      caption: "A blurry shape in dense brush that resembles a fox.",
      confidence: 0.42
    });
    const parsed = parseTagResponse(raw, taxonomy, 0.7);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.status).toBe("flagged");
      expect(parsed.flagReason).toBe("LOW_CONFIDENCE: 0.42");
    }
  });

  it("flags unknown subjects outside the taxonomy", () => {
    const raw = JSON.stringify({
      subject: "arctic hare",
      category: "animals",
      attributes: ["white fur", "snow"],
      caption: "A white hare crouched in deep winter snow.",
      confidence: 0.88
    });
    const parsed = parseTagResponse(raw, taxonomy, 0.7);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.status).toBe("flagged");
      expect(parsed.canonicalSubject).toBeNull();
      expect(parsed.flagReason).toBe("UNKNOWN_SUBJECT: arctic hare");
    }
  });
});
