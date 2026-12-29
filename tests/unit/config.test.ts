import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";

describe("loadConfig", () => {
  it("loads valid gemini configuration with defaults", () => {
    const cfg = loadConfig({
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/image_relevance",
      AI_PROVIDER: "gemini",
      GEMINI_API_KEY: "test-placeholder-key-12345"
    });

    expect(cfg.PORT).toBe(3000);
    expect(cfg.AI_PROVIDER).toBe("gemini");
    expect(cfg.VISION_MODEL).toBe("gemini-3.5-flash-lite");
    expect(cfg.EMBEDDING_MODEL).toBe("gemini-embedding-001");
    expect(cfg.EMBEDDING_DIMENSIONS).toBe(768);
    expect(cfg.MIN_SIMILARITY).toBe(0.55);
    expect(cfg.MIN_IMAGE_CONFIDENCE).toBe(0.7);
    expect(cfg.MATCH_TOP_K).toBe(10);
    expect(cfg.MAX_TAG_ATTEMPTS).toBe(3);
  });

  it("allows omitting GEMINI_API_KEY when AI_PROVIDER is fake", () => {
    const cfg = loadConfig({
      DATABASE_URL: "postgres://postgres:postgres@localhost:5432/image_relevance",
      AI_PROVIDER: "fake"
    });

    expect(cfg.AI_PROVIDER).toBe("fake");
    expect(cfg.GEMINI_API_KEY).toBeUndefined();
  });

  it("fails fast naming invalid or missing variables without leaking secret values", () => {
    const secretValue = "super-secret-too-short";
    expect(() =>
      loadConfig({
        DATABASE_URL: "mysql://user:secretpass@localhost/db",
        AI_PROVIDER: "gemini",
        GEMINI_API_KEY: secretValue
      })
    ).toThrowError(/DATABASE_URL/);

    try {
      loadConfig({
        DATABASE_URL: "mysql://user:secretpass@localhost/db",
        AI_PROVIDER: "gemini",
        GEMINI_API_KEY: "short"
      });
      expect.unreachable("should have thrown");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      expect(message).toContain("DATABASE_URL");
      expect(message).toContain("GEMINI_API_KEY");
      expect(message).not.toContain("secretpass");
      expect(message).not.toContain("short");
    }
  });
});
