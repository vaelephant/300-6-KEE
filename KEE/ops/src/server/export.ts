import "server-only";
import { toCsv } from "@/lib/csv";
import type { ListFilters } from "@/lib/filters";
import { OpsError } from "./errors";
import { opsEnv } from "./env";
import { listAssets, listRisks, listTenants, getUsage } from "./services";

const REPORTS = {
  tenants: ["orgId", "name", "application", "status", "effectivePlan", "kbCount", "storageBytes", "searches", "lastActiveAt"],
  assets: ["orgId", "kbId", "kind", "readyDocs", "unmeasuredDocs", "measuredTokens", "libraryChunks", "activeChunks"],
  usage: ["channel", "metric", "value"],
  risks: ["orgId", "resource", "limit", "used", "risk"],
} as const;

export async function buildExport(report: keyof typeof REPORTS, filters: ListFilters, columns?: string[]) {
  const allowed = REPORTS[report];
  if (!allowed) throw new OpsError(400, "BAD_REQUEST", "未知报表");
  const selected = (columns?.length ? columns : [...allowed]).filter((column) =>
    (allowed as readonly string[]).includes(column),
  );
  if (selected.length === 0) throw new OpsError(400, "BAD_REQUEST", "没有可导出字段");

  const wide = { ...filters, page: 1, pageSize: 100 as const };
  let rows: Record<string, unknown>[] = [];
  if (report === "tenants") {
    const first = await listTenants(wide, 30000);
    if (Number(first.total) > opsEnv().exportLimit) {
      throw new OpsError(413, "EXPORT_TOO_LARGE", "超过 5 万行，请缩小筛选范围");
    }
    rows = first.items as Record<string, unknown>[];
    const pages = Math.ceil(Number(first.total) / 100);
    for (let page = 2; page <= pages; page += 1) {
      const next = await listTenants({ ...wide, page }, 30000);
      rows.push(...(next.items as Record<string, unknown>[]));
    }
  } else if (report === "assets") {
    const first = await listAssets(wide, 30000);
    if (Number(first.total) > opsEnv().exportLimit) {
      throw new OpsError(413, "EXPORT_TOO_LARGE", "超过 5 万行，请缩小筛选范围");
    }
    rows = first.items as Record<string, unknown>[];
    const pages = Math.ceil(Number(first.total) / 100);
    for (let page = 2; page <= pages; page += 1) {
      const next = await listAssets({ ...wide, page }, 30000);
      rows.push(...(next.items as Record<string, unknown>[]));
    }
  } else if (report === "risks") {
    const risks = await listRisks(filters);
    if (risks.items.length > opsEnv().exportLimit) {
      throw new OpsError(413, "EXPORT_TOO_LARGE", "超过 5 万行，请缩小筛选范围");
    }
    rows = risks.items as unknown as Record<string, unknown>[];
  } else {
    const usage = await getUsage(filters);
    rows = Object.entries(usage)
      .filter(([, value]) => typeof value !== "object")
      .map(([metric, value]) => ({ channel: usage.channel, metric, value: value ?? "" }));
  }

  const csv = toCsv(
    selected,
    rows.map((row) => selected.map((column) => (row[column] == null ? "" : String(row[column])))),
  );
  return { csv, rows: rows.length, filename: `${report}-${filters.from}-${filters.to}.csv` };
}
