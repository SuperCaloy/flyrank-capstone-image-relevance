import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export type AiOperation = "vision" | "embedding";

export interface ModelPricing {
  vision?: {
    inputPer1MUsd: number;
    outputPer1MUsd: number;
  };
  embedding?: {
    inputPer1MUsd: number;
  };
}

export interface PricingConfig {
  verifiedAt: string;
  sourceUrl: string;
  freeTier: boolean;
  models: Record<string, ModelPricing>;
}

let cachedPricing: PricingConfig | null = null;

export function loadPricing(filePath = resolve(process.cwd(), "config/pricing.json")): PricingConfig {
  if (cachedPricing && filePath === resolve(process.cwd(), "config/pricing.json")) {
    return cachedPricing;
  }
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as PricingConfig;
  if (filePath === resolve(process.cwd(), "config/pricing.json")) {
    cachedPricing = parsed;
  }
  return parsed;
}

function round8(value: number): number {
  return Math.round(value * 100_000_000) / 100_000_000;
}

export function estimateCost(
  params: {
    model: string;
    operation: AiOperation;
    inputTokens: number;
    outputTokens: number;
  },
  pricing: PricingConfig
): { estimatedCostUsd: number; billedCostUsd: number } {
  const modelPricing = pricing.models[params.model];
  if (!modelPricing) {
    throw new Error(`UNKNOWN_MODEL: ${params.model}`);
  }

  let estimated = 0;
  if (params.operation === "vision") {
    if (!modelPricing.vision) {
      throw new Error(`UNKNOWN_MODEL: ${params.model} does not support vision pricing`);
    }
    estimated =
      (params.inputTokens * modelPricing.vision.inputPer1MUsd +
        params.outputTokens * modelPricing.vision.outputPer1MUsd) /
      1_000_000;
  } else {
    if (!modelPricing.embedding) {
      throw new Error(`UNKNOWN_MODEL: ${params.model} does not support embedding pricing`);
    }
    estimated = (params.inputTokens * modelPricing.embedding.inputPer1MUsd) / 1_000_000;
  }

  const estimatedCostUsd = round8(Math.max(0, estimated));
  return {
    estimatedCostUsd,
    billedCostUsd: pricing.freeTier ? 0 : estimatedCostUsd
  };
}

export function worstCaseCost(
  model: string,
  operation: AiOperation,
  pricing: PricingConfig
): number {
  if (operation === "vision") {
    return estimateCost({ model, operation, inputTokens: 1500, outputTokens: 500 }, pricing)
      .estimatedCostUsd;
  }
  return estimateCost({ model, operation, inputTokens: 2000, outputTokens: 0 }, pricing)
    .estimatedCostUsd;
}

export interface BudgetCheckInput {
  estimatedCostUsd: number;
  spentTodayUsd: number;
  runSpentUsd: number;
  dailyBudgetUsd: number;
  runBudgetUsd: number;
}

export type BudgetCheckResult =
  | { allowed: true }
  | { allowed: false; reason: "DAILY_BUDGET_EXCEEDED" | "RUN_BUDGET_EXCEEDED" };

export function checkBudget(input: BudgetCheckInput): BudgetCheckResult {
  if (input.spentTodayUsd + input.estimatedCostUsd > input.dailyBudgetUsd) {
    return { allowed: false, reason: "DAILY_BUDGET_EXCEEDED" };
  }
  if (input.runSpentUsd + input.estimatedCostUsd > input.runBudgetUsd) {
    return { allowed: false, reason: "RUN_BUDGET_EXCEEDED" };
  }
  return { allowed: true };
}
