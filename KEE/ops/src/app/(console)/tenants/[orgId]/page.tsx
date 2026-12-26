"use client";

import Link from "next/link";
import { Suspense, use } from "react";
import { useSearchParams } from "next/navigation";
import { LoadState } from "@/components/LoadState";
import { TrendChart } from "@/components/TrendChart";
import { useOps } from "@/components/useOps";
import { formatBytes, formatRatio, statusLabel } from "@/lib/format";
import { quotaRatio } from "@/lib/metrics";

function progress(limit: unknown, used: unknown) {
  const ratio = quotaRatio(limit == null ? null : String(limit), String(used ?? "0"));
  if (limit == null) return "不限";
  if (String(limit) === "0") return Number(used ?? 0) > 0 ? "未开放（已有占用）" : "未开放";
  return formatRatio(ratio);
}

function TenantInner({ orgId }: { orgId: string }) {
  const params = useSearchParams();
  const { data, error, loading, reload } = useOps<{
    tenant: Record<string, unknown>;
    limits: Record<string, unknown> | null;
    kbs: Array<Record<string, string>>;
    events: Array<Record<string, unknown>>;
    series: Array<Record<string, string | null>>;
  }>(`/api/ops/v1/tenants/${orgId}`);
  if (loading) return <LoadState />;
  if (error || !data) return <LoadState error={error} onRetry={reload} />;
  const tenant = data.tenant;
  const limits = data.limits;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">{String(tenant.name)}</h1>
      <div className="text-sm text-[var(--ink-2)]">
        {String(tenant.org_id)} · {statusLabel(String(tenant.status))} · 平台停用 {String(tenant.platform_disabled)} · 应用暂停{" "}
        {String(tenant.app_suspended)} · 来源 {tenant.application ? String(tenant.application) : "未绑定应用"}
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-[var(--line)] p-3 text-sm">工作区 {String(tenant.workspace_count)}</div>
        <div className="rounded-xl border border-[var(--line)] p-3 text-sm">
          成员 {String(tenant.member_count)} · 服务账号 {String(tenant.service_account_count)}
        </div>
        <div className="rounded-xl border border-[var(--line)] p-3 text-sm">
          生效 {String(tenant.effective_plan)} / 分配 {String(tenant.assigned_plan)} / 覆盖 {String(tenant.override_plan ?? "—")}
          <div>到期 {String(tenant.expires_at ?? "—")} · 手工 {String(tenant.manual)}</div>
        </div>
      </div>
      {limits ? (
        <div className="grid gap-3 md:grid-cols-4 text-sm">
          <div className="rounded-xl border border-[var(--line)] p-3">
            计费存储 {formatBytes(limits.storage_bytes == null ? null : String(limits.storage_bytes))} ·{" "}
            {progress(limits.storage_limit, limits.storage_bytes)}
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            配额文档 {String(limits.documents ?? "—")} · {progress(limits.document_limit, limits.documents)}
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            知识库 {String(limits.bases ?? "—")} · {progress(limits.base_limit, limits.bases)}
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            本月检索 {String(limits.month_searches ?? "0")} · {progress(limits.search_limit, limits.month_searches)}
          </div>
        </div>
      ) : null}
      <TrendChart data={data.series} series={[{ key: "searches", name: "检索" }]} />
      <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
        <table className="min-w-full text-sm">
          <thead>
            <tr>
              <th className="px-3 py-2 text-left">知识库</th>
              <th className="px-3 py-2 text-left">类型</th>
              <th className="px-3 py-2 text-left">就绪文档</th>
              <th className="px-3 py-2 text-left">Tokens</th>
            </tr>
          </thead>
          <tbody>
            {data.kbs.map((kb) => (
              <tr key={kb.kbId} className="border-t border-[var(--line)]">
                <td className="px-3 py-2">
                  <Link href={`/tenants/${orgId}/kbs/${kb.kbId}?${params.toString()}`}>{kb.kbId}</Link>
                </td>
                <td className="px-3 py-2">{kb.kind}</td>
                <td className="u-num px-3 py-2">{kb.readyDocs}</td>
                <td className="u-num px-3 py-2">{kb.unmeasuredDocs !== "0" ? `≥${kb.measuredTokens}` : kb.measuredTokens}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="text-sm">
        <h2 className="mb-2 font-medium">最近计量事件</h2>
        <ul className="space-y-1">
          {data.events.map((event) => (
            <li key={String(event.id)}>
              {String(event.occurredAt)} · {String(event.kind)} · {String(event.label)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function TenantPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = use(params);
  return (
    <Suspense fallback={<LoadState />}>
      <TenantInner orgId={orgId} />
    </Suspense>
  );
}
