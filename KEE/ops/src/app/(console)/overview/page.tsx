"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { LoadState } from "@/components/LoadState";
import { StatCard } from "@/components/StatCard";
import { TrendChart } from "@/components/TrendChart";
import { useOps } from "@/components/useOps";
import { dash, formatBytes, formatRatio } from "@/lib/format";

type Overview = {
  snapshots: {
    tenants: string;
    newTenants: string;
    activeTenants: string;
    activeRate: number | null;
    monthSearches: string;
    sourceTokens: string | null;
    billedStorage: string | null;
    todayIncomplete: boolean;
    spaceStale: boolean;
    spaceAsOf: string | null;
  };
  series: Array<Record<string, string | null>>;
  applications: Array<{ application: string; tenants: string }>;
  risks: Array<{ orgId: string; resource: string; risk: string; used: string; ratio: number | null }>;
};

function OverviewInner() {
  const params = useSearchParams();
  const { data, meta, error, loading, reload } = useOps<Overview>("/api/ops/v1/overview");
  if (loading) return <LoadState />;
  if (error || !data) return <LoadState error={error} onRetry={reload} />;
  const query = params.toString();
  const range = {
    from: String(meta?.from ?? params.get("from") ?? ""),
    to: String(meta?.to ?? params.get("to") ?? ""),
    asOf: String(meta?.asOf ?? data.snapshots.spaceAsOf ?? ""),
  };
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-medium">总览</h1>
      {data.snapshots.todayIncomplete ? <div className="text-sm text-[var(--ink-2)]">今日未完</div> : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
        <StatCard id="tenants" label="当前租户" value={data.snapshots.tenants} hint="当前快照" href={`/tenants?${query}`} range={range} />
        <StatCard id="newTenants" label="区间新增" value={data.snapshots.newTenants} hint="区间流量" href={`/tenants?${query}`} range={range} />
        <StatCard
          id="activeTenants"
          label="业务活跃"
          value={data.snapshots.activeTenants}
          hint={`活跃率 ${formatRatio(data.snapshots.activeRate)} · 资源活跃`}
          href={`/tenants?${query}`}
          range={range}
        />
        <StatCard
          id="monthSearches"
          label="本月检索"
          value={data.snapshots.monthSearches}
          hint="当前配额月"
          href={`/usage?${query ? `${query}&` : ""}channel=search`}
          range={range}
        />
        <StatCard id="sourceTokens" label="原文 Tokens" value={dash(data.snapshots.sourceTokens)} hint="当前资产" href={`/assets?${query}`} range={range} />
        <StatCard
          id="billedStorage"
          label="计费存储"
          value={formatBytes(data.snapshots.billedStorage)}
          hint={data.snapshots.spaceStale ? "快照可能过期" : "当前快照"}
          href={`/resources?${query}`}
          range={range}
        />
      </div>
      <section>
        <h2 className="mb-2 text-base">检索与模型用量</h2>
        <p className="mb-2 text-xs text-[var(--ink-2)]">单位：次。检索与模型分列，不加总。</p>
        <TrendChart
          data={data.series}
          series={[
            { key: "searches", name: "检索" },
            { key: "model_calls", name: "模型" },
          ]}
        />
      </section>
      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <h2 className="mb-2 text-base">应用分布</h2>
          <p className="mb-2 text-xs text-[var(--ink-2)]">表示租户归属，不解释为每次请求来源。</p>
          <ul className="space-y-1 text-sm">
            {data.applications.map((row) => (
              <li key={row.application} className="flex justify-between">
                <a href={`/tenants?${query ? `${query}&` : ""}application=${encodeURIComponent(row.application)}`}>{row.application}</a>
                <span className="u-num">{row.tenants}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <h2 className="mb-2 text-base">额度风险 Top 10</h2>
          <ul className="space-y-1 text-sm">
            {data.risks.length === 0 ? <li className="text-[var(--ink-2)]">当前没有额度风险</li> : null}
            {data.risks.map((row) => (
              <li key={`${row.orgId}-${row.resource}`}>
                <a href={`/tenants/${row.orgId}?${query}`}>{row.orgId.slice(0, 8)}</a> · {row.resource} · {row.risk} · {row.used}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

export default function OverviewPage() {
  return (
    <Suspense fallback={<LoadState />}>
      <OverviewInner />
    </Suspense>
  );
}
