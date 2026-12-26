import { describe, expect, it } from "vitest";
import {
  activeRate,
  contextCoverage,
  errorRate,
  formatSourceTokens,
  modelCoverage,
  quotaRisk,
  quotaRatio,
} from "@/lib/metrics";

describe("metric dictionary", () => {
  it("computes API error rate and leaves empty denominators null", () => {
    expect(errorRate("10", "2")).toBe(0.2);
    expect(errorRate("0", "0")).toBeNull();
  });

  it("computes model usage coverage and flags unknown calls", () => {
    expect(modelCoverage("2", "1")).toEqual({ coverage: 0.5, incomplete: true });
    expect(modelCoverage("0", "0")).toEqual({ coverage: null, incomplete: false });
  });

  it("formats source tokens with a known lower bound", () => {
    expect(formatSourceTokens({ measured: "1200", unmeasured: "1", readyDocs: "2" })).toEqual({
      display: "≥1200",
      warning: "PARTIAL_SOURCE_TOKENS",
    });
    expect(formatSourceTokens({ measured: "0", unmeasured: "2", readyDocs: "2" })).toEqual({
      display: null,
      warning: "UNKNOWN_SOURCE_TOKENS",
    });
    expect(formatSourceTokens({ measured: "0", unmeasured: "0", readyDocs: "0" })).toEqual({
      display: "0",
      warning: null,
    });
  });

  it("computes active rate against organizations existing at range end", () => {
    expect(activeRate(1, 2)).toBe(0.5);
    expect(activeRate(0, 0)).toBeNull();
  });

  it("classifies quota thresholds without hiding overage", () => {
    expect(quotaRisk(null, "10")).toBe("unlimited");
    expect(quotaRisk("0", "0")).toBe("closed");
    expect(quotaRisk("0", "3")).toBe("closed_with_usage");
    expect(quotaRisk("100", "79")).toBe("normal");
    expect(quotaRisk("100", "80")).toBe("warn");
    expect(quotaRisk("100", "90")).toBe("high");
    expect(quotaRisk("100", "100")).toBe("reached");
    expect(quotaRisk("100", "120")).toBe("reached");
    expect(quotaRatio("100", "120")).toBe(1.2);
  });

  it("computes context coverage after summing numerators and denominators", () => {
    expect(contextCoverage({ ready: 1, eligible: 4, level: 2 })).toEqual({
      coverage: 0.25,
      label: null,
    });
    expect(contextCoverage({ ready: 0, eligible: 4, level: 0 })).toEqual({
      coverage: null,
      label: "未启用",
    });
  });
});
