import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadTaxonomy } from "../../src/domain/taxonomy.js";
import type { CorpusManifest } from "../../scripts/download-corpus.js";

describe("corpus manifest", () => {
  it("contains at least 40 licensed images across at least 4 categories under 5 MB", () => {
    const manifestPath = resolve(process.cwd(), "corpus/manifest.json");
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as CorpusManifest;
    const taxonomy = loadTaxonomy();
    const validSubjects = new Set(taxonomy.subjects.map((s) => s.slug));

    expect(manifest.entries.length).toBeGreaterThanOrEqual(40);
    const categories = new Set(manifest.entries.map((e) => e.category));
    expect(categories.size).toBeGreaterThanOrEqual(4);

    const fileNames = new Set<string>();
    const urls = new Set<string>();
    const hashes = new Set<string>();
    let totalBytes = 0;

    for (const entry of manifest.entries) {
      expect(validSubjects.has(entry.subjectSlug)).toBe(true);
      expect(entry.source === "unsplash" || entry.source === "pexels").toBe(true);
      expect(entry.sourceUrl.startsWith("https://")).toBe(true);
      expect(entry.downloadUrl.startsWith("https://")).toBe(true);
      expect(entry.photographer.trim().length).toBeGreaterThan(0);
      expect(entry.license.trim().length).toBeGreaterThan(0);
      expect(entry.licenseUrl.startsWith("https://")).toBe(true);

      expect(fileNames.has(entry.fileName)).toBe(false);
      fileNames.add(entry.fileName);

      expect(urls.has(entry.sourceUrl)).toBe(false);
      urls.add(entry.sourceUrl);

      if (entry.sha256) {
        expect(entry.sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(hashes.has(entry.sha256)).toBe(false);
        hashes.add(entry.sha256);
      }

      const imagePath = resolve(process.cwd(), "corpus/images", entry.fileName);
      if (existsSync(imagePath)) {
        totalBytes += statSync(imagePath).size;
      }
    }

    expect(manifest.entries.some((e) => e.expectLowConfidence === true)).toBe(true);
    expect(totalBytes).toBeLessThanOrEqual(5 * 1024 * 1024);
  });
});
