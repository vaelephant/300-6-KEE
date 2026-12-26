"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoadState } from "@/components/LoadState";
import { downloadExport, useOps } from "@/components/useOps";
import { formatRatio } from "@/lib/format";

function UsageInner() {
  const router = useRouter();
  const params = useSearchParams();
  const channel = params.get("channel") ?? "api";
  const { data, error, loading, reload } = useOps<Record<string, unknown>>("/api/ops/v1/usage");
  if (loading) return <LoadState />;
  if (error || !data) return <LoadState error={error} onRetry={reload} />;
  const routes = (data.routes as Array<Record<string, string>> | undefined) ?? [];
  const ranks = (data.ranks as Array<Record<string, string>> | undefined) ?? [];
  const labels = (data.labels as Array<Record<string, string>> | undefined) ?? [];
  const searchRoute = data.searchRoute as { samples?: string; p50?: string | null; p95?: string | null } | undefined;
  return (
    <div className="space-y-4">
      <div className="flex justify-between">
        <h1 className="text-xl font-medium">使用分析</h1>
        <button className="rounded-md border border-[var(--line)] px-2 py-1 text-sm" onClick={() => downloadExport("usage", params)}>
          导出 CSV
        </button>
      </div>
      <div className="flex gap-2 text-sm">
        {["api", "search", "model"].map((item) => (
          <button
            key={item}
            className={`rounded-md border px-2 py-1 ${channel === item ? "bg-[var(--surface-2)]" : ""}`}
            onClick={() => {
              const next = new URLSearchParams(params.toString());
              next.set("channel", item);
              router.push(`/usage?${next.toString()}`);
            }}
          >
            {item === "api" ? "API" : item === "search" ? "检索" : "模型"}
          </button>
        ))}
      </div>
      {channel === "api" ? (
        <div className="space-y-2 text-sm">
          <div>
            请求量 {String(data.calls)} · 失败 {String(data.failed)} · 错误率 {formatRatio(data.errorRate as number | null)}
          </div>
          <div>
            P50 {String(data.p50 ?? "—")} ms · P95 {String(data.p95 ?? "—")} ms · 样本 {String(data.samples)}
          </div>
          <div>
            搜索路由 P50 {String(searchRoute?.p50 ?? "—")} ms · P95 {String(searchRoute?.p95 ?? "—")} ms · 样本{" "}
            {String(searchRoute?.samples ?? "0")}
          </div>
          <table className="min-w-full text-sm">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left">路由</th>
                <th className="px-3 py-2 text-left">请求</th>
                <th className="px-3 py-2 text-left">失败</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((row) => (
                <tr key={row.label} className="border-t border-[var(--line)]">
                  <td className="px-3 py-2">{row.label}</td>
                  <td className="u-num px-3 py-2">{row.calls}</td>
                  <td className="u-num px-3 py-2">{row.failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {channel === "search" ? (
        <div className="space-y-2 text-sm">
          <div>准入检索 {String(data.searches)}</div>
          <p className="text-[var(--ink-2)]">{String(data.note ?? "")}</p>
          <table className="min-w-full text-sm">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left">租户</th>
                <th className="px-3 py-2 text-left">知识库</th>
                <th className="px-3 py-2 text-left">准入次数</th>
              </tr>
            </thead>
            <tbody>
              {ranks.map((row) => (
                <tr key={`${row.orgId}-${row.kbId}`} className="border-t border-[var(--line)]">
                  <td className="px-3 py-2">{row.orgId.slice(0, 8)}</td>
                  <td className="px-3 py-2">{row.kbId}</td>
                  <td className="u-num px-3 py-2">{row.searches}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {channel === "model" ? (
        <div className="space-y-2 text-sm">
          <div>
            记录 {String(data.modelCalls)} · 输入 {String(data.inputTokens)} · 输出 {String(data.outputTokens)} · 覆盖率{" "}
            {formatRatio(data.coverage as number | null)}
            {data.incomplete ? " · 用量不完整" : ""}
          </div>
          <p className="text-[var(--ink-2)]">{String(data.note ?? "")}</p>
          <table className="min-w-full text-sm">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left">标签</th>
                <th className="px-3 py-2 text-left">分类</th>
                <th className="px-3 py-2 text-left">次数</th>
                <th className="px-3 py-2 text-left">已知输入</th>
                <th className="px-3 py-2 text-left">已知输出</th>
                <th className="px-3 py-2 text-left">未知次数</th>
              </tr>
            </thead>
            <tbody>
              {labels.map((row) => (
                <tr key={row.label} className="border-t border-[var(--line)]">
                  <td className="px-3 py-2">{row.label}</td>
                  <td className="px-3 py-2">{row.classified}</td>
                  <td className="u-num px-3 py-2">{row.calls}</td>
                  <td className="u-num px-3 py-2">{row.inputTokens}</td>
                  <td className="u-num px-3 py-2">{row.outputTokens}</td>
                  <td className="u-num px-3 py-2">{row.unknownCalls}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

export default function UsagePage() {
  return (
    <Suspense fallback={<LoadState />}>
      <UsageInner />
    </Suspense>
  );
}
