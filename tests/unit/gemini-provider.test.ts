import { describe, expect, it, vi } from "vitest";
import { GeminiAiProvider, type GeminiClientLike } from "../../src/ai/gemini-provider.js";
import { FakeAiProvider, buildFakeEmbedding } from "../../src/ai/fake-provider.js";

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return dot;
}

describe("GeminiAiProvider and FakeAiProvider", () => {
  it("passes structured JSON schema to Gemini vision and extracts token counts", async () => {
    const generateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        subject: "red fox",
        category: "animals",
        attributes: ["orange fur", "forest"],
        caption: "A red fox standing in a forest.",
        confidence: 0.94
      }),
      usageMetadata: { promptTokenCount: 512, candidatesTokenCount: 64 }
    });
    const embedContent = vi.fn().mockResolvedValue({
      embeddings: [{ values: new Array(768).fill(0.01) }],
      usageMetadata: { promptTokenCount: 25 }
    });
    const client: GeminiClientLike = { models: { generateContent, embedContent } };

    const provider = new GeminiAiProvider({
      apiKey: "fake-secret-do-not-leak",
      visionModel: "gemini-2.5-flash",
      embeddingModel: "gemini-embedding-001",
      client
    });

    const vision = await provider.analyzeImage({
      imageBytes: Buffer.from([1, 2, 3]),
      mimeType: "image/jpeg",
      fileName: "red-fox-01.jpg"
    });
    expect(vision.inputTokens).toBe(512);
    expect(vision.outputTokens).toBe(64);
    expect(generateContent).toHaveBeenCalledTimes(1);
    const visionArg = generateContent.mock.calls[0]?.[0] as { config: Record<string, unknown> };
    expect(visionArg.config.responseMimeType).toBe("application/json");
    expect(visionArg.config.responseSchema).toBeDefined();

    const embed = await provider.embed({ text: "Vulpes vulpes behavior", dimensions: 768 });
    expect(embed.vector).toHaveLength(768);
    expect(embed.inputTokens).toBe(25);
    const embedArg = embedContent.mock.calls[0]?.[0] as { config: Record<string, unknown> };
    expect(embedArg.config.taskType).toBe("SEMANTIC_SIMILARITY");
    expect(embedArg.config.outputDimensionality).toBe(768);
  });

  it("maps 429 as retryable and 401 as non-retryable without leaking the api key", async () => {
    const rateLimitedClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn().mockRejectedValue(Object.assign(new Error("429 quota"), { status: 429 })),
        embedContent: vi.fn()
      }
    };
    const authFailClient: GeminiClientLike = {
      models: {
        generateContent: vi
          .fn()
          .mockRejectedValue(Object.assign(new Error("401 invalid key secret-xyz"), { status: 401 })),
        embedContent: vi.fn()
      }
    };

    const p1 = new GeminiAiProvider({
      apiKey: "secret-xyz-12345",
      visionModel: "gemini-2.5-flash",
      embeddingModel: "gemini-embedding-001",
      client: rateLimitedClient
    });
    await expect(
      p1.analyzeImage({ imageBytes: Buffer.from([1]), mimeType: "image/jpeg", fileName: "a.jpg" })
    ).rejects.toMatchObject({ code: "RATE_LIMITED", retryable: true });

    const p2 = new GeminiAiProvider({
      apiKey: "secret-xyz-12345",
      visionModel: "gemini-2.5-flash",
      embeddingModel: "gemini-embedding-001",
      client: authFailClient
    });
    try {
      await p2.analyzeImage({ imageBytes: Buffer.from([1]), mimeType: "image/jpeg", fileName: "a.jpg" });
      expect.unreachable("expected error");
    } catch (err) {
      expect(err).toMatchObject({ code: "AUTH_ERROR", retryable: false });
      expect(String(err)).not.toContain("secret-xyz");
    }
  });

  it("produces semantically clustered deterministic vectors in FakeAiProvider", async () => {
    const foxPost = buildFakeEmbedding("The behavior of Vulpes vulpes in winter");
    const foxCaption = buildFakeEmbedding("A red fox standing in a forest");
    const wolfCaption = buildFakeEmbedding("A gray wolf standing in a forest");
    const dogCaption = buildFakeEmbedding("A golden retriever dog outdoors");
    const financePost = buildFakeEmbedding("Quarterly software microservices finance");

    const simFox = cosine(foxPost, foxCaption);
    const simWolf = cosine(foxPost, wolfCaption);
    const simDog = cosine(foxPost, dogCaption);
    const simFinance = cosine(financePost, foxCaption);

    expect(simFox).toBeGreaterThan(0.95);
    expect(simFox).toBeGreaterThan(simWolf);
    expect(simWolf).toBeGreaterThan(simDog);
    expect(simFinance).toBeLessThan(0.1);

    const fake = new FakeAiProvider();
    const res = await fake.analyzeImage({
      imageBytes: Buffer.from([1]),
      mimeType: "image/jpeg",
      fileName: "deer-ambiguous.jpg"
    });
    expect(JSON.parse(res.rawText).confidence).toBeLessThan(0.7);
  });
});
