"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoadState } from "@/components/LoadState";
import { Pager } from "@/components/Pager";
import { downloadExport, useOps } from "@/components/useOps";
import { formatSourceTokens } from "@/lib/metrics";

function AssetsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, error, loading, reload } = useOps<{
    items: Array<Record<string, string | boolean | null>>;
    vectors: Array<Record<string, string | number>>;
    note: string;
    total: string;
  }>("/api/ops/v1/assets");
  if (loading) return <LoadState />;
  if (error || !data) return <LoadState error={error} onRetry={reload} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-between">
        <h1 className="text-xl font-medium">知识资产</h1>
        <button className="rounded-md border border-[var(--line)] px-2 py-1 text-sm" onClick={() => downloadExport("assets", params)}>
          导出 CSV
        </button>
      </div>
      <p className="text-sm text-[var(--ink-2)]">{data.note}</p>
      <select
        value={params.get("kind") ?? ""}
        className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-sm"
        onChange={(event) => {
          const next = new URLSearchParams(params.toString());
          if (event.target.value) next.set("kind", event.target.value);
          else next.delete("kind");
          next.set("page", "1");
          router.push(`/assets?${next.toString()}`);
        }}
      >
        <option value="">全部库类型</option>
        <option value="knowledge">知识库</option>
        <option value="memory">记忆库</option>
      </select>
      {data.items.length === 0 ? <LoadState empty /> : null}
      <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
        <table className="min-w-full text-sm">
          <thead>
            <tr>
              {["租户", "库", "类型", "就绪", "未就绪", "未计量", "Tokens", "文库切片", "活跃切片", "原始向量", "增强向量", "对账"].map((head) => (
                <th key={head} className="px-3 py-2 text-left font-medium">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.items.map((row) => {
              const tokens = formatSourceTokens({
                measured: String(row.measuredTokens ?? "0"),
                unmeasured: String(row.unmeasuredDocs ?? "0"),
                readyDocs: String(row.readyDocs ?? "0"),
              });
              return (
                <tr key={String(row.kbId)} className="border-t border-[var(--line)]">
                  <td className="px-3 py-2">{String(row.orgId).slice(0, 8)}</td>
                  <td className="px-3 py-2">{String(row.kbId).slice(0, 8)}</td>
                  <td className="px-3 py-2">{String(row.kind)}</td>
                  <td className="u-num px-3 py-2">{String(row.readyDocs)}</td>
                  <td className="u-num px-3 py-2">{String(row.unreadyDocs)}</td>
                  <td className="u-num px-3 py-2">{String(row.unmeasuredDocs)}</td>
                  <td className="u-num px-3 py-2">{tokens.display ?? "未知"}</td>
                  <td className="u-num px-3 py-2">{String(row.libraryChunks)}</td>
                  <td className="u-num px-3 py-2">{row.activeChunks == null ? "—" : String(row.activeChunks)}</td>
                  <td className="u-num px-3 py-2">{row.originalVectors == null ? "—" : String(row.originalVectors)}</td>
                  <td className="u-num px-3 py-2">{row.contextVectors == null ? "—" : String(row.contextVectors)}</td>
                  <td className="px-3 py-2">{row.chunkMismatch ? "切片差异" : "一致"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div>
        <h2 className="mb-2 text-base">向量维度分布</h2>
        <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
          <table className="min-w-full text-sm">
            <thead>
              <tr>
                {["库", "类型", "维度", "条数", "载荷估算"].map((head) => (
                  <th key={head} className="px-3 py-2 text-left">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.vectors.map((row) => (
                <tr key={`${row.kbId}-${row.vectorKind}-${row.dims}`} className="border-t border-[var(--line)]">
                  <td className="px-3 py-2">{String(row.kbId).slice(0, 8)}</td>
                  <td className="px-3 py-2">{String(row.vectorKind)}</td>
                  <td className="u-num px-3 py-2">{String(row.dims)}</td>
                  <td className="u-num px-3 py-2">{String(row.vectors)}</td>
                  <td className="u-num px-3 py-2">{String(row.payloadBytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Pager total={data.total} />
    </div>
  );
}

export default function AssetsPage() {
  return (
    <Suspense fallback={<LoadState />}>
      <AssetsInner />
    </Suspense>
  );
}
