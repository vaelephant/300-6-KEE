"use client";

import Link from "next/link";
import { Suspense } from "react";
import { LoadState } from "@/components/LoadState";
import { useOps } from "@/components/useOps";
import { formatRatio } from "@/lib/format";

function ContextInner() {
  const { data, error, loading, reload } = useOps<{
    coverage: number | null;
    note: string;
    levels: Array<{ level: string; kbs: string }>;
    items: Array<Record<string, string | number | null>>;
  }>("/api/ops/v1/context");
  if (loading) return <LoadState />;
  if (error || !data) return <LoadState error={error} onRetry={reload} />;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">增强检索加工</h1>
      <div className="text-sm">平台覆盖率 {formatRatio(data.coverage)}</div>
      <div className="text-sm">
        {data.levels.map((row) => (
          <span key={row.level} className="mr-3">
            L{row.level} {row.kbs}
          </span>
        ))}
      </div>
      <p className="text-sm text-[var(--ink-2)]">{data.note}</p>
      <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
        <table className="min-w-full text-sm">
          <thead>
            <tr>
              {["租户", "库", "级别", "覆盖", "排队", "运行", "失败", "待补算", "最近模型"].map((head) => (
                <th key={head} className="px-3 py-2 text-left">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.items.map((row) => (
              <tr key={String(row.kbId)} className="border-t border-[var(--line)]">
                <td className="px-3 py-2">{String(row.orgId).slice(0, 8)}</td>
                <td className="px-3 py-2">
                  <Link href={`/tenants/${row.orgId}/kbs/${row.kbId}`}>{String(row.kbId).slice(0, 8)}</Link>
                </td>
                <td className="px-3 py-2">{String(row.coverageLabel ?? `L${row.contextLevel}`)}</td>
                <td className="px-3 py-2">{formatRatio(row.coverage as number | null)}</td>
                <td className="u-num px-3 py-2">{String(row.queued)}</td>
                <td className="u-num px-3 py-2">{String(row.running)}</td>
                <td className="u-num px-3 py-2">{String(row.failed)}</td>
                <td className="u-num px-3 py-2">{String(row.backfill)}</td>
                <td className="px-3 py-2">{row.contextModel ? String(row.contextModel) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ContextPage() {
  return (
    <Suspense fallback={<LoadState />}>
      <ContextInner />
    </Suspense>
  );
}
