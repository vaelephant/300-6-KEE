import "server-only";

export function opsEnv() {
  const origin = process.env.KEE_OPS_ORIGIN?.trim() || "http://127.0.0.1:8317";
  return {
    port: Number(process.env.PORT ?? "8317"),
    keeApiBaseUrl: (process.env.KEE_API_BASE_URL ?? "http://127.0.0.1:1516/api/v1").replace(/\/$/, ""),
    origin,
    databaseUrl: process.env.KEE_OPS_DATABASE_URL ?? "",
    adminIds: (process.env.KEE_OPS_ADMIN_IDS ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
    timezone: process.env.KEE_OPS_TIMEZONE ?? "Asia/Shanghai",
    poolMax: Number(process.env.KEE_OPS_POOL_MAX ?? "5"),
    sessionIdleMinutes: Number(process.env.KEE_OPS_SESSION_IDLE_MINUTES ?? "30"),
    sessionAbsoluteHours: 8,
    exportLimit: Number(process.env.KEE_OPS_EXPORT_LIMIT ?? "50000"),
    cookieSecure: origin.startsWith("https://"),
    meterCoverageStart: process.env.KEE_OPS_METER_COVERAGE_START?.trim() || null,
  };
}
