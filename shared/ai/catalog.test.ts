import { describe, expect, it } from "vitest";
import {
  MODELS,
  MAX_OUTPUT,
  modelFor,
  enabledModelFor,
  reserveCost,
  usageCost,
} from "./catalog";
describe("AI model eligibility and metering", () => {
  it("locks every tier to Luna during the pilot", () => {
    for (const tier of ["base", "premium", "max"] as const) {
      expect(enabledModelFor("gpt-5.6-luna", tier).name).toBe("Luna");
      for (const id of ["gpt-5.6-terra", "gpt-5.6-sol", "gpt-6-astra"])
        expect(() => enabledModelFor(id, tier)).toThrow("PLAN_MODEL_DENIED");
    }
  });
  it("denies paid and unknown models on Base, including internal steps", () => {
    expect(modelFor("gpt-5.6-luna", "base").base).toBe(true);
    expect(() => modelFor("gpt-6-astra", "base")).toThrow("PLAN_MODEL_DENIED");
    expect(() => modelFor("arbitrary-model", "max")).toThrow(
      "PLAN_MODEL_DENIED",
    );
  });
  it("separates cache categories, keeps fractional credits, and includes reasoning once", () => {
    expect(
      usageCost(MODELS[0], {
        input_tokens: 1000,
        input_tokens_details: { cached_tokens: 300, cache_write_tokens: 200 },
        output_tokens: 100,
      }),
    ).toBe(276);
    expect(usageCost(MODELS[0], { input_tokens: 1, output_tokens: 1 })).toBe(2);
  });
  it("reserves for the most expensive input category and all capped output", () => {
    for (const m of MODELS)
      expect(reserveCost(m, 5000)).toBeGreaterThanOrEqual(
        usageCost(m, {
          input_tokens: 5000,
          input_tokens_details: { cache_write_tokens: 5000 },
          output_tokens: MAX_OUTPUT,
        }),
      );
    expect(() => reserveCost(MODELS[0], 60001)).toThrow("CONTEXT_LIMIT");
    expect(() =>
      usageCost(MODELS[0], {
        input_tokens: 1,
        output_tokens: 1,
        input_tokens_details: { cached_tokens: 2 },
      }),
    ).toThrow("INVALID_USAGE");
    expect(() =>
      usageCost(MODELS[0], { input_tokens: 1, output_tokens: 3001 }),
    ).toThrow("USAGE_REQUIRES_REVIEW");
  });
});
