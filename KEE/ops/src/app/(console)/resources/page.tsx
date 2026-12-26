"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { LoadState } from "@/components/LoadState";
import { downloadExport, useOps } from "@/components/useOps";
import { formatBytes, riskLabel } from "@/lib/format";

function ResourcesInner() {
  const params = useSearchParams();
  const { data, error, loading, reload } = useOps<{
    plans: Array<{ plan: string; name: string; tenants: string }>;
    billedStorage: string;
    trashBytes: string;
    activeLeases: string;
    risks: Array<{ orgId: string; resource: string; risk: string; used: string; limit: string | null; ratio: number | null }>;
    riskTenants: number;
    expiring7: Array<{ orgId: string; name: string; expiresAt: string }>;
    expiring30: Array<{ orgId: string; name: string; expiresAt: string }>;
    expired: Array<{ orgId: string; name: string; expiresAt: string; assignedPlan: string; overridePlan: string | null; effectivePlan: string }>;
    note: string;
  }>("/api/ops/v1/resources");
  if (loading) return <LoadState />;
  if (error || !data) return <LoadState error={error} onRetry={reload} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-between">
        <h1 className="text-xl font-medium">套餐与配额</h1>
        <button className="rounded-md border border-[var(--line)] px-2 py-1 text-sm" onClick={() => downloadExport("risks", params)}>
          导出风险清单
        </button>
      </div>
      <p className="text-sm text-[var(--ink-2)]">{data.note}</p>
      <div className="text-sm">
        计费空间 {formatBytes(data.billedStorage)} · 回收站 {formatBytes(data.trashBytes)} · 当前有效租约 {data.activeLeases} · 风险租户{" "}
        {data.riskTenants} · 7 日内到期 {data.expiring7.length} · 30 日内到期 {data.expiring30.length} · 已到期 {data.expired.length}
      </div>
      <ul className="text-sm">
        {data.plans.map((plan) => (
          <li key={plan.plan}>
            {plan.name}（{plan.plan}） · {plan.tenants}
          </li>
        ))}
      </ul>
      <ul className="text-sm">
        {data.risks.map((row) => (
          <li key={`${row.orgId}-${row.resource}`}>
            {row.orgId.slice(0, 8)} · {row.resource} · {riskLabel(row.risk)} · {row.used}/{row.limit ?? "不限"}
            {row.ratio != null && Number.isFinite(row.ratio) ? ` · ${(row.ratio * 100).toFixed(1)}%` : ""}
          </li>
        ))}
      </ul>
      <div className="text-sm">
        <h2 className="mb-2 font-medium">已到期</h2>
        {data.expired.map((row) => (
          <div key={row.orgId}>
            {row.name} · 分配 {row.assignedPlan} · 覆盖 {row.overridePlan ?? "—"} · 生效 {row.effectivePlan} · {row.expiresAt}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ResourcesPage() {
  return (
    <Suspense fallback={<LoadState />}>
      <ResourcesInner />
    </Suspense>
  );
}
