"use client";

import { Suspense, use } from "react";
import { LoadState } from "@/components/LoadState";
import { useOps } from "@/components/useOps";

const LABELS: Record<string, string> = {
  orgId: "租户",
  workspaceId: "工作区",
  kbId: "知识库",
  kind: "类型",
  contextLevel: "增强级别",
  readyDocs: "就绪文档",
  unreadyDocs: "未就绪",
  unmeasuredDocs: "未计量",
  measuredTokens: "原文 Tokens",
  libraryChunks: "文库切片",
  activeChunks: "活跃切片",
  originalVectors: "原始向量",
  contextVectors: "增强向量",
  coveredChunks: "向量覆盖切片",
  contextEligible: "可加工文档",
  contextReady: "加工完成",
  contextQueued: "排队",
  contextRunning: "运行",
  contextFailed: "失败",
  contextModel: "最近成功模型",
};

function KbInner({ orgId, kbId }: { orgId: string; kbId: string }) {
  const { data, error, loading, reload } = useOps<Record<string, unknown>>(`/api/ops/v1/tenants/${orgId}/kbs/${kbId}`);
  if (loading) return <LoadState />;
  if (error || !data) return <LoadState error={error} onRetry={reload} />;
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-medium">知识库汇总</h1>
      <p className="text-sm text-[var(--ink-2)]">仅显示汇总元数据，不含正文、文件名或向量原文。</p>
      <dl className="grid gap-2 text-sm md:grid-cols-2">
        {Object.entries(LABELS).map(([key, label]) => (
          <div key={key} className="rounded-xl border border-[var(--line)] p-3">
            <dt className="text-[var(--ink-2)]">{label}</dt>
            <dd className="u-num">{data[key] == null ? "—" : String(data[key])}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function KbPage({ params }: { params: Promise<{ orgId: string; kbId: string }> }) {
  const { orgId, kbId } = use(params);
  return (
    <Suspense fallback={<LoadState />}>
      <KbInner orgId={orgId} kbId={kbId} />
    </Suspense>
  );
}
