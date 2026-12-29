import { GoogleGenAI, Type } from "@google/genai";
import {
  AiProviderError,
  type AiProvider,
  type EmbedRequest,
  type EmbedResult,
  type VisionRequest,
  type VisionResult
} from "./provider.js";

export interface GeminiClientLike {
  models: {
    generateContent(params: Record<string, unknown>): Promise<{
      text?: string;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
      };
    }>;
    embedContent(params: Record<string, unknown>): Promise<{
      embeddings?: Array<{ values?: number[] }>;
      embedding?: { values?: number[] };
      usageMetadata?: { promptTokenCount?: number };
    }>;
  };
}

export interface GeminiProviderOptions {
  apiKey: string;
  visionModel: string;
  embeddingModel: string;
  client?: GeminiClientLike;
}

const VISION_SYSTEM_INSTRUCTION =
  "You are an image cataloguer. Describe only what is visibly present. Return JSON only.";

const VISION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    subject: { type: Type.STRING },
    category: { type: Type.STRING },
    attributes: {
      type: Type.ARRAY,
      items: { type: Type.STRING }
    },
    caption: { type: Type.STRING },
    confidence: { type: Type.NUMBER }
  },
  required: ["subject", "category", "attributes", "caption", "confidence"],
  propertyOrdering: ["subject", "category", "attributes", "caption", "confidence"]
};

function mapProviderError(err: unknown): AiProviderError {
  if (err instanceof AiProviderError) {
    return err;
  }
  const message = err instanceof Error ? err.message : String(err);
  const status =
    err !== null && typeof err === "object" && "status" in err
      ? Number((err as { status?: unknown }).status)
      : undefined;

  if (status === 429 || /rate.?limit|quota|429/i.test(message)) {
    return new AiProviderError("RATE_LIMITED", "Provider rate limit reached", true, 429);
  }
  if (status === 401 || status === 403 || /api.?key|unauthorized|forbidden/i.test(message)) {
    return new AiProviderError("AUTH_ERROR", "Provider authentication failed", false, status ?? 401);
  }
  if ((status !== undefined && status >= 500) || /timeout|ETIMEDOUT|ECONNRESET/i.test(message)) {
    return new AiProviderError("PROVIDER_UNAVAILABLE", "Provider temporary failure", true, status);
  }
  if (status === 404 || /not found|unknown model/i.test(message)) {
    return new AiProviderError("UNKNOWN_MODEL", "Configured provider model was not found", false, status ?? 404);
  }
  return new AiProviderError("PROVIDER_ERROR", "Provider request failed", true, status);
}

export class GeminiAiProvider implements AiProvider {
  public readonly name = "gemini";
  public readonly visionModel: string;
  public readonly embeddingModel: string;
  private readonly client: GeminiClientLike;

  constructor(options: GeminiProviderOptions) {
    this.visionModel = options.visionModel;
    this.embeddingModel = options.embeddingModel;
    this.client =
      options.client ??
      (new GoogleGenAI({ apiKey: options.apiKey }) as unknown as GeminiClientLike);
  }

  async analyzeImage(req: VisionRequest): Promise<VisionResult> {
    const start = Date.now();
    try {
      const response = await this.client.models.generateContent({
        model: this.visionModel,
        contents: [
          {
            inlineData: {
              mimeType: req.mimeType,
              data: req.imageBytes.toString("base64")
            }
          },
          {
            text: "Identify the primary visible subject, broad category (animals, plants, landscapes, food, or architecture), 2 to 8 concise visual attributes, one factual caption (10 to 240 chars), and confidence score from 0 to 1."
          }
        ],
        config: {
          systemInstruction: VISION_SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: VISION_RESPONSE_SCHEMA,
          temperature: 0
        }
      });

      return {
        provider: this.name,
        model: this.visionModel,
        rawText: response.text ?? "",
        inputTokens: response.usageMetadata?.promptTokenCount ?? Math.ceil(req.imageBytes.length / 400),
        outputTokens: response.usageMetadata?.candidatesTokenCount ?? Math.ceil((response.text?.length ?? 0) / 4),
        latencyMs: Date.now() - start
      };
    } catch (err) {
      throw mapProviderError(err);
    }
  }

  async embed(req: EmbedRequest): Promise<EmbedResult> {
    const start = Date.now();
    try {
      const response = await this.client.models.embedContent({
        model: this.embeddingModel,
        contents: req.text,
        config: {
          taskType: "SEMANTIC_SIMILARITY",
          outputDimensionality: req.dimensions
        }
      });

      const values = response.embeddings?.[0]?.values ?? response.embedding?.values ?? [];
      return {
        provider: this.name,
        model: this.embeddingModel,
        vector: values,
        inputTokens: response.usageMetadata?.promptTokenCount ?? Math.ceil(req.text.length / 4),
        latencyMs: Date.now() - start
      };
    } catch (err) {
      throw mapProviderError(err);
    }
  }
}
