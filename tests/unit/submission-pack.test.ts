import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import type { CorpusManifest } from "../../scripts/download-corpus.js";
import type { EvalPost } from "../../src/domain/eval.js";

describe("submission pack", () => {
  it("contains all required Section 11 files and valid capstone.yaml", () => {
    for (const file of [
      "README.md",
      "capstone.yaml",
      "EVIDENCE.md",
      "BUILDLOG.md",
      ".env.example",
      "LICENSE",
      "Dockerfile",
      "docker-compose.yml"
    ]) {
      expect(existsSync(resolve(process.cwd(), file))).toBe(true);
    }

    const yamlText = readFileSync(resolve(process.cwd(), "capstone.yaml"), "utf8");
    const manifest = parseYaml(yamlText) as {
      name: string;
      run: string;
      seed: string;
      test: string;
      base_url: string;
      health: string;
      endpoints: string[];
    };

    expect(manifest.name).toBe("flyrank-capstone-image-relevance");
    expect(manifest.run).toContain("docker compose up");
    expect(manifest.seed).toContain("seed");
    expect(manifest.base_url).toBe("http://localhost:3000");
    expect(manifest.health).toBe("GET /health");
    expect(manifest.endpoints).toEqual(
      expect.arrayContaining([
        "POST /api/images/batch",
        "GET /api/posts/:id/images",
        "POST /api/posts/:id/images/check",
        "POST /api/suggestions/:id/review",
        "GET /api/costs"
      ])
    );
  });

  it("aligns eval/posts.json expectedImageFile entries with corpus/manifest.json", () => {
    const corpus = JSON.parse(readFileSync(resolve(process.cwd(), "corpus/manifest.json"), "utf8")) as CorpusManifest;
    const files = new Set(corpus.entries.map((e) => e.fileName));
    const evalPosts = JSON.parse(readFileSync(resolve(process.cwd(), "eval/posts.json"), "utf8")) as EvalPost[];

    expect(evalPosts.length).toBeGreaterThanOrEqual(12);
    const labeled = evalPosts.filter((p) => p.expectedImageFile !== null);
    const noMatch = evalPosts.filter((p) => p.expectedImageFile === null);
    expect(labeled.length).toBeGreaterThanOrEqual(10);
    expect(noMatch.length).toBeGreaterThanOrEqual(2);

    for (const post of labeled) {
      expect(files.has(post.expectedImageFile!)).toBe(true);
    }
  });
});
