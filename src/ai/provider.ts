export interface VisionRequest {
  imageBytes: Buffer;
  mimeType: string;
  fileName: string;
}

export interface VisionResult {
  provider: string;
  model: string;
  rawText: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

export interface EmbedRequest {
  text: string;
  dimensions: number;
}

export interface EmbedResult {
  provider: string;
  model: string;
  vector: number[];
  inputTokens: number;
  latencyMs: number;
}

export class AiProviderError extends Error {
  public readonly code: string;
  public readonly retryable: boolean;
  public readonly statusCode?: number;

  constructor(code: string, message: string, retryable: boolean, statusCode?: number) {
    super(message);
    this.name = "AiProviderError";
    this.code = code;
    this.retryable = retryable;
    this.statusCode = statusCode;
  }
}

export interface AiProvider {
  readonly name: string;
  readonly visionModel: string;
  readonly embeddingModel: string;
  analyzeImage(req: VisionRequest): Promise<VisionResult>;
  embed(req: EmbedRequest): Promise<EmbedResult>;
}
