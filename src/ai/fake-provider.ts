import {
  AiProviderError,
  type AiProvider,
  type EmbedRequest,
  type EmbedResult,
  type VisionRequest,
  type VisionResult
} from "./provider.js";
import { normalizeText } from "../domain/taxonomy.js";

export interface FakeVisionOverride {
  rawText?: string;
  throwError?: AiProviderError;
  failTimes?: number;
  subject?: string;
  category?: string;
  attributes?: string[];
  caption?: string;
  confidence?: number;
}

const SUBJECT_CLUSTERS: Array<{ match: RegExp; weights: Record<number, number> }> = [
  { match: /\b(red fox(?:es)?|vulpes vulpes|vulpes|fox(?:es)?|reynard)\b/i, weights: { 0: 1.0, 1: 0.45, 2: 0.2 } },
  { match: /\b(gray wol(?:f|ves)|grey wol(?:f|ves)|timber wol(?:f|ves)|canis lupus|wol(?:f|ves))\b/i, weights: { 0: 0.6, 1: 0.85, 2: 0.25 } },
  { match: /\b(domestic dogs?|golden retrievers?|canis familiaris|pupp(?:y|ies)|dogs?)\b/i, weights: { 0: 0.3, 1: 0.35, 2: 0.9 } },
  { match: /\b(brown bears?|grizzly bears?|ursus arctos|bears?)\b/i, weights: { 3: 1.0, 1: 0.2 } },
  { match: /\b(white tailed deer|deer|stag|buck|doe)\b/i, weights: { 4: 1.0, 1: 0.15 } },
  { match: /\b(sunflowers?|helianthus)\b/i, weights: { 10: 1.0, 15: 0.2 } },
  { match: /\b(monstera)\b/i, weights: { 11: 1.0, 15: 0.2 } },
  { match: /\b(red roses?|roses?|rosa)\b/i, weights: { 12: 1.0, 15: 0.2 } },
  { match: /\b(cact(?:us|i)|saguaro)\b/i, weights: { 13: 1.0, 15: 0.2 } },
  { match: /\b(ferns?|fronds?)\b/i, weights: { 14: 1.0, 15: 0.2 } },
  { match: /\b(snowy mountains?|alpine peaks?|mountain peaks?|mountain ranges?|mountains?)\b/i, weights: { 20: 1.0, 25: 0.2 } },
  { match: /\b(desert dunes|sand dunes|sahara|desert)\b/i, weights: { 21: 1.0, 25: 0.2 } },
  { match: /\b(ocean cliffs?|coastal cliffs?|sea cliffs?|cliffs?)\b/i, weights: { 22: 1.0, 25: 0.2 } },
  { match: /\b(pine forests?|evergreen forests?|conifer forests?|misty forests?)\b/i, weights: { 23: 1.0, 25: 0.2 } },
  { match: /\b(waterfalls?|cascades?)\b/i, weights: { 24: 1.0, 25: 0.2 } },
  { match: /\b(pizzas?|margherita|neapolitan)\b/i, weights: { 30: 1.0, 35: 0.2 } },
  { match: /\b(sushi|nigiri|maki|sashimi)\b/i, weights: { 31: 1.0, 35: 0.2 } },
  { match: /\b(ramen|noodle soup|tonkotsu)\b/i, weights: { 32: 1.0, 35: 0.2 } },
  { match: /\b(sourdough|artisan bread|bread loaf)\b/i, weights: { 33: 1.0, 35: 0.2 } },
  { match: /\b(salads?|garden salad|vegetable salad)\b/i, weights: { 34: 1.0, 35: 0.2 } },
  { match: /\b(suspension bridges?|cable bridges?|bridges?)\b/i, weights: { 40: 1.0, 45: 0.2 } },
  { match: /\b(gothic cathedrals?|cathedrals?|church spires?)\b/i, weights: { 41: 1.0, 45: 0.2 } },
  { match: /\b(glass skyscrapers?|skyscrapers?|modern towers?|high rise)\b/i, weights: { 42: 1.0, 45: 0.2 } },
  { match: /\b(wooden cabins?|log cabins?|timber cabins?|cabins?)\b/i, weights: { 43: 1.0, 45: 0.2 } },
  { match: /\b(lighthouses?|beacon towers?)\b/i, weights: { 44: 1.0, 45: 0.2 } },
  { match: /\b(kubernetes|microservices|quarterly earnings|blockchain|accounting|software|finance)\b/i, weights: { 90: 1.0 } }
];

export function buildFakeEmbedding(text: string, dimensions = 768): number[] {
  const normalized = normalizeText(text);
  const vec = new Array<number>(dimensions).fill(0);
  let matched = false;

  for (const cluster of SUBJECT_CLUSTERS) {
    if (cluster.match.test(normalized)) {
      matched = true;
      for (const [idxStr, weight] of Object.entries(cluster.weights)) {
        const idx = Number(idxStr);
        if (idx < dimensions) {
          vec[idx] = (vec[idx] ?? 0) + weight;
        }
      }
    }
  }

  if (!matched) {
    // Deterministic hash fallback into high dimensions so unknown topics remain orthogonal.
    let hash = 2166136261;
    for (let i = 0; i < normalized.length; i++) {
      hash ^= normalized.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = 100 + (Math.abs(hash) % Math.max(1, dimensions - 100));
    vec[idx] = 1.0;
  }

  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  if (norm === 0) {
    vec[dimensions - 1] = 1;
    return vec;
  }
  return vec.map((v) => v / norm);
}

function inferMetadataFromFileName(fileName: string): {
  subject: string;
  category: string;
  attributes: string[];
  caption: string;
  confidence: number;
} {
  const lower = fileName.toLowerCase();
  const isAmbiguous = lower.includes("ambiguous");

  const table: Array<[RegExp, string, string, string[], string]> = [
    [/red-fox/, "red fox", "animals", ["orange fur", "wild", "forest"], "A red fox photographed in a natural outdoor setting."],
    [/gray-wolf/, "gray wolf", "animals", ["gray fur", "wild", "canine"], "A gray wolf standing alert in a forested wilderness."],
    [/domestic-dog/, "domestic dog", "animals", ["friendly", "pet", "outdoor"], "A domestic golden retriever dog outdoors in daylight."],
    [/brown-bear/, "brown bear", "animals", ["brown fur", "large", "wild"], "A brown bear moving through a natural habitat."],
    [/deer/, "white-tailed deer", "animals", ["antlers", "forest", "wild"], "A white-tailed deer standing among trees in the forest."],
    [/sunflower/, "sunflower", "plants", ["yellow petals", "flower", "outdoor"], "A bright sunflower blooming under open daylight."],
    [/monstera/, "monstera plant", "plants", ["green leaf", "tropical", "plant"], "A tropical monstera leaf with characteristic splits."],
    [/red-rose/, "red rose", "plants", ["red petals", "bloom", "floral"], "A close-up of a blooming red rose flower."],
    [/cactus/, "cactus", "plants", ["desert", "green", "spines"], "A tall desert cactus standing under clear skies."],
    [/fern/, "fern", "plants", ["green frond", "foliage", "forest"], "Green fern fronds growing in a shaded forest."],
    [/snowy-mountain/, "snowy mountain", "landscapes", ["snow", "peak", "alpine"], "A dramatic snow-capped mountain peak against the sky."],
    [/desert-dunes/, "desert dunes", "landscapes", ["sand", "dunes", "arid"], "Sweeping desert sand dunes lit by low sunlight."],
    [/ocean-cliff/, "ocean cliff", "landscapes", ["coast", "rocky", "sea"], "A rugged rocky ocean cliff overlooking coastal waves."],
    [/pine-forest/, "pine forest", "landscapes", ["trees", "evergreen", "mist"], "A dense evergreen pine forest draped in soft mist."],
    [/waterfall/, "waterfall", "landscapes", ["water", "cascade", "nature"], "A cascading waterfall flowing through lush greenery."],
    [/pizza/, "pizza", "food", ["cheese", "baked", "crust"], "A wood-fired margherita pizza with melted cheese and basil."],
    [/sushi/, "sushi", "food", ["rice", "fish", "platter"], "An arranged platter of fresh sushi and nigiri rolls."],
    [/ramen/, "ramen", "food", ["noodles", "broth", "bowl"], "A steaming bowl of savory ramen noodle soup."],
    [/sourdough/, "sourdough bread", "food", ["crust", "loaf", "artisan"], "A freshly baked artisan sourdough bread loaf."],
    [/salad/, "salad", "food", ["greens", "fresh", "bowl"], "A fresh bowl of crisp green garden salad."],
    [/bridge/, "suspension bridge", "architecture", ["cables", "span", "steel"], "A sweeping suspension bridge spanning across water."],
    [/cathedral/, "gothic cathedral", "architecture", ["stone", "spires", "historic"], "A historic gothic cathedral with towering stone spires."],
    [/skyscraper/, "glass skyscraper", "architecture", ["glass", "modern", "tower"], "A tall modern glass skyscraper rising toward the sky."],
    [/cabin/, "wooden cabin", "architecture", ["timber", "forest", "shelter"], "A rustic wooden cabin nestled among tall trees."],
    [/lighthouse/, "lighthouse", "architecture", ["coastal", "stone", "tower"], "A stone lighthouse standing beside the rocky coast."]
  ];

  for (const [pattern, subject, category, attributes, caption] of table) {
    if (pattern.test(lower)) {
      return {
        subject,
        category,
        attributes,
        caption,
        confidence: isAmbiguous ? 0.48 : 0.92
      };
    }
  }

  return {
    subject: "unclassified object",
    category: "unknown",
    attributes: ["unclear", "generic"],
    caption: "An image whose primary subject is unclear and requires manual review.",
    confidence: 0.4
  };
}

export class FakeAiProvider implements AiProvider {
  public readonly name = "fake";
  public readonly visionModel: string;
  public readonly embeddingModel: string;
  private readonly overrides: Record<string, FakeVisionOverride>;
  private readonly failCounters = new Map<string, number>();

  constructor(options?: {
    visionModel?: string;
    embeddingModel?: string;
    overrides?: Record<string, FakeVisionOverride>;
  }) {
    this.visionModel = options?.visionModel ?? "fake-vision";
    this.embeddingModel = options?.embeddingModel ?? "fake-embed";
    this.overrides = options?.overrides ?? {};
  }

  async analyzeImage(req: VisionRequest): Promise<VisionResult> {
    const override = this.overrides[req.fileName];
    if (override?.throwError) {
      const seen = this.failCounters.get(req.fileName) ?? 0;
      if (override.failTimes === undefined || seen < override.failTimes) {
        this.failCounters.set(req.fileName, seen + 1);
        throw override.throwError;
      }
    }

    if (override?.rawText !== undefined) {
      return {
        provider: this.name,
        model: this.visionModel,
        rawText: override.rawText,
        inputTokens: 400,
        outputTokens: 80,
        latencyMs: 5
      };
    }

    const base = inferMetadataFromFileName(req.fileName);
    const payload = {
      subject: override?.subject ?? base.subject,
      category: override?.category ?? base.category,
      attributes: override?.attributes ?? base.attributes,
      caption: override?.caption ?? base.caption,
      confidence: override?.confidence ?? base.confidence
    };

    return {
      provider: this.name,
      model: this.visionModel,
      rawText: JSON.stringify(payload),
      inputTokens: 400,
      outputTokens: 80,
      latencyMs: 5
    };
  }

  async embed(req: EmbedRequest): Promise<EmbedResult> {
    return {
      provider: this.name,
      model: this.embeddingModel,
      vector: buildFakeEmbedding(req.text, req.dimensions),
      inputTokens: Math.max(10, Math.ceil(req.text.length / 4)),
      latencyMs: 3
    };
  }
}
