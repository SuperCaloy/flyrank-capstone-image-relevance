import { describe, expect, it } from "vitest";
import { describeSubjects, loadTaxonomy, normalizeText, resolveSubject } from "../../src/domain/taxonomy.js";
import { derivePostIntent } from "../../src/domain/post-intent.js";

describe("taxonomy and post intent", () => {
  const taxonomy = loadTaxonomy();

  it("has at least 5 categories and 25 subjects with unique normalized aliases", () => {
    expect(taxonomy.categories.length).toBeGreaterThanOrEqual(5);
    expect(taxonomy.subjects.length).toBeGreaterThanOrEqual(25);
    const seen = new Map<string, string>();
    for (const subject of taxonomy.subjects) {
      for (const alias of [subject.slug, subject.label, ...subject.aliases]) {
        const key = normalizeText(alias);
        const owner = seen.get(key);
        expect(owner === undefined || owner === subject.slug).toBe(true);
        seen.set(key, subject.slug);
      }
    }
  });

  it("resolves Vulpes vulpes and common names to red_fox", () => {
    expect(resolveSubject("Vulpes vulpes", taxonomy)?.slug).toBe("red_fox");
    expect(resolveSubject("Red-Fox!", taxonomy)?.slug).toBe("red_fox");
    expect(resolveSubject("grey wolf", taxonomy)?.slug).toBe("gray_wolf");
    expect(resolveSubject("unknown cryptid", taxonomy)).toBeNull();
  });

  it("derives post intent using longest-alias word-boundary matching", () => {
    const intent = derivePostIntent(
      {
        title: "The secret life of Vulpes vulpes",
        body: "Observing a red fox hunting in winter forests.",
        category: "animals"
      },
      taxonomy
    );
    expect(intent).toEqual({ category: "animals", expectedSubjects: ["red_fox"] });
    expect(describeSubjects(["red_fox", "gray_wolf"], taxonomy)).toBe("red fox or gray wolf");
  });

  it("returns empty expectedSubjects when no taxonomy alias appears on word boundaries", () => {
    const intent = derivePostIntent(
      {
        title: "Quarterly software engineering metrics",
        body: "A foxglove is a flowering plant, and dogged persistence matters.",
        category: "animals"
      },
      taxonomy
    );
    expect(intent.expectedSubjects).toEqual([]);
  });
});
