export type QuotaRisk =
  | "unlimited"
  | "closed"
  | "closed_with_usage"
  | "normal"
  | "warn"
  | "high"
  | "reached";

function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function errorRate(calls: string, failed: string): number | null {
  const total = toNumber(calls) ?? 0;
  if (total <= 0) return null;
  return (toNumber(failed) ?? 0) / total;
}

export function modelCoverage(
  modelCalls: string,
  unknownCalls: string,
): { coverage: number | null; incomplete: boolean } {
  const total = toNumber(modelCalls) ?? 0;
  const unknown = toNumber(unknownCalls) ?? 0;
  if (total <= 0) return { coverage: null, incomplete: false };
  return { coverage: (total - unknown) / total, incomplete: unknown > 0 };
}

export function formatSourceTokens(input: {
  measured: string;
  unmeasured: string;
  readyDocs: string;
}): { display: string | null; warning: string | null } {
  const ready = toNumber(input.readyDocs) ?? 0;
  const unmeasured = toNumber(input.unmeasured) ?? 0;
  if (ready === 0) return { display: "0", warning: null };
  if (unmeasured > 0 && (toNumber(input.measured) ?? 0) === 0 && unmeasured === ready) {
    return { display: null, warning: "UNKNOWN_SOURCE_TOKENS" };
  }
  if (unmeasured > 0) return { display: `≥${input.measured}`, warning: "PARTIAL_SOURCE_TOKENS" };
  return { display: input.measured, warning: null };
}

export function activeRate(active: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return active / denominator;
}

export function quotaRatio(limit: string | null, used: string): number | null {
  if (limit === null) return null;
  const cap = toNumber(limit);
  const value = toNumber(used) ?? 0;
  if (cap === null) return null;
  if (cap === 0) return value > 0 ? Number.POSITIVE_INFINITY : 0;
  return value / cap;
}

export function quotaRisk(limit: string | null, used: string): QuotaRisk {
  if (limit === null) return "unlimited";
  const cap = toNumber(limit) ?? 0;
  const value = toNumber(used) ?? 0;
  if (cap === 0) return value > 0 ? "closed_with_usage" : "closed";
  const ratio = value / cap;
  if (ratio >= 1) return "reached";
  if (ratio >= 0.9) return "high";
  if (ratio >= 0.8) return "warn";
  return "normal";
}

export function contextCoverage(input: {
  ready: number;
  eligible: number;
  level: number;
}): { coverage: number | null; label: string | null } {
  if (input.level <= 0) return { coverage: null, label: "未启用" };
  if (input.eligible <= 0) return { coverage: null, label: null };
  return { coverage: input.ready / input.eligible, label: null };
}

export function asCount(value: unknown): string {
  if (value === null || value === undefined) return "0";
  return String(value);
}

export function asNullableCount(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}
