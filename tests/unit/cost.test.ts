import { describe, expect, it } from "vitest";
import { checkBudget, estimateCost, loadPricing, worstCaseCost } from "../../src/domain/cost.js";

describe("cost model and budget guard", () => {
  const pricing = loadPricing();

  it("estimates vision token costs with zero billed cost on free tier", () => {
    const cost = estimateCost(
      { model: "gemini-2.5-flash", operation: "vision", inputTokens: 1000, outputTokens: 200 },
      pricing
    );
    expect(cost.estimatedCostUsd).toBeCloseTo(0.0008, 8);
    expect(cost.billedCostUsd).toBe(0);
  });

  it("estimates embedding token costs ignoring output tokens", () => {
    const cost = estimateCost(
      { model: "gemini-embedding-001", operation: "embedding", inputTokens: 2000, outputTokens: 500 },
      pricing
    );
    expect(cost.estimatedCostUsd).toBeCloseTo(0.0003, 8);
    expect(cost.billedCostUsd).toBe(0);
  });

  it("bills full estimated cost when freeTier is false", () => {
    const paidPricing = { ...pricing, freeTier: false };
    const cost = estimateCost(
      { model: "gemini-embedding-001", operation: "embedding", inputTokens: 1000, outputTokens: 0 },
      paidPricing
    );
    expect(cost.billedCostUsd).toBe(cost.estimatedCostUsd);
  });

  it("throws UNKNOWN_MODEL for unconfigured models", () => {
    expect(() =>
      estimateCost(
        { model: "does-not-exist", operation: "vision", inputTokens: 100, outputTokens: 10 },
        pricing
      )
    ).toThrowError(/UNKNOWN_MODEL/);
  });

  it("computes worstCaseCost and denies calls exceeding daily or run budget", () => {
    expect(worstCaseCost("gemini-2.5-flash", "vision", pricing)).toBeGreaterThan(0);

    expect(
      checkBudget({
        estimatedCostUsd: 0.1,
        spentTodayUsd: 0.95,
        runSpentUsd: 0.1,
        dailyBudgetUsd: 1.0,
        runBudgetUsd: 0.5
      })
    ).toEqual({ allowed: false, reason: "DAILY_BUDGET_EXCEEDED" });

    expect(
      checkBudget({
        estimatedCostUsd: 0.1,
        spentTodayUsd: 0.1,
        runSpentUsd: 0.45,
        dailyBudgetUsd: 1.0,
        runBudgetUsd: 0.5
      })
    ).toEqual({ allowed: false, reason: "RUN_BUDGET_EXCEEDED" });

    expect(
      checkBudget({
        estimatedCostUsd: 0.01,
        spentTodayUsd: 0.1,
        runSpentUsd: 0.1,
        dailyBudgetUsd: 1.0,
        runBudgetUsd: 0.5
      })
    ).toEqual({ allowed: true });
  });
});
