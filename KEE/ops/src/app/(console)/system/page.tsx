"use client";

import { Suspense } from "react";
import { LoadState } from "@/components/LoadState";
import { useOps } from "@/components/useOps";

function SystemInner() {
  const { data, error, loading, reload } = useOps<{
    database: string;
    migrationVersion: string | null;
    refresh: Array<Record<string, unknown>>;
    unmeasuredDocuments: string;
    unknownModelCalls: string;
  }>("/api/ops/v1/system");
  if (loading) return <LoadState />;
  if (error || !data) return <LoadState error={error} onRetry={reload} />;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">系统状态</h1>
      <div className="text-sm">数据库 {data.database}</div>
      <div className="text-sm">迁移版本 {data.migrationVersion ?? "—"}</div>
      <div className="text-sm">未计量文档 {data.unmeasuredDocuments} · 未知模型用量 {data.unknownModelCalls}</div>
      <ul className="text-sm">
        {data.refresh.map((row) => (
          <li key={String(row.object_name)}>
            {String(row.object_name)} · {String(row.last_status)} · 上次成功 {String(row.last_success_at ?? "—")} · 耗时{" "}
            {String(row.last_duration_ms ?? "—")} ms ·{row.stale ? " 已过期" : " 有效"}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function SystemPage() {
  return (
    <Suspense fallback={<LoadState />}>
      <SystemInner />
    </Suspense>
  );
}
