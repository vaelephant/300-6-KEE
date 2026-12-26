"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { DataTable } from "@/components/DataTable";
import { LoadState } from "@/components/LoadState";
import { Pager } from "@/components/Pager";
import { downloadExport, useOps } from "@/components/useOps";
import { formatBytes, shortId, statusLabel } from "@/lib/format";

type TenantList = {
  items: Array<{
    orgId: string;
    name: string;
    application: string | null;
    status: string;
    effectivePlan: string | null;
    kbCount: string;
    storageBytes: string | null;
    searches: string;
    lastActiveAt: string | null;
  }>;
  total: string;
};

function TenantsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, error, loading, reload } = useOps<TenantList>("/api/ops/v1/tenants");
  const [q, setQ] = useState(params.get("q") ?? "");

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.set("page", "1");
    router.push(`/tenants?${next.toString()}`);
  }

  if (loading) return <LoadState />;
  if (error || !data) return <LoadState error={error} onRetry={reload} />;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-medium">租户</h1>
        <button className="rounded-md border border-[var(--line)] px-2 py-1 text-sm" onClick={() => downloadExport("tenants", params)}>
          导出 CSV
        </button>
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter("q", q);
        }}
      >
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="名称或 UUID"
          className="w-64 rounded-md border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-sm"
        />
        <select
          value={params.get("status") ?? ""}
          className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-sm"
          onChange={(event) => setFilter("status", event.target.value)}
        >
          <option value="">全部状态</option>
          <option value="normal">正常</option>
          <option value="disabled">平台停用</option>
          <option value="suspended">应用暂停</option>
        </select>
        <select
          value={params.get("plan") ?? ""}
          className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-sm"
          onChange={(event) => setFilter("plan", event.target.value)}
        >
          <option value="">当前套餐</option>
          <option value="legacy">legacy</option>
          <option value="basic">basic</option>
          <option value="pro">pro</option>
          <option value="full">full</option>
        </select>
        <select
          value={params.get("risk") ?? ""}
          className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-sm"
          onChange={(event) => setFilter("risk", event.target.value)}
        >
          <option value="">全部风险</option>
          <option value="warn">提醒</option>
          <option value="high">高风险</option>
          <option value="reached">已达限</option>
          <option value="closed_with_usage">未开放且有占用</option>
        </select>
        <input
          defaultValue={params.get("application") ?? ""}
          placeholder="应用"
          className="w-32 rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-sm"
          onBlur={(event) => setFilter("application", event.target.value)}
        />
        <button className="rounded-md border border-[var(--line)] px-2 py-1 text-sm">搜索</button>
        <button
          type="button"
          className="rounded-md border border-[var(--line)] px-2 py-1 text-sm"
          onClick={() => router.push("/tenants")}
        >
          清除筛选
        </button>
      </form>
      {data.items.length === 0 ? <LoadState empty /> : null}
      <DataTable
        data={data.items}
        columns={[
          {
            header: "名称",
            cell: ({ row }) => <Link href={`/tenants/${row.original.orgId}?${params.toString()}`}>{row.original.name}</Link>,
          },
          {
            header: "短 ID",
            cell: ({ row }) => (
              <button onClick={() => navigator.clipboard.writeText(row.original.orgId)} title={row.original.orgId}>
                {shortId(row.original.orgId)}
              </button>
            ),
          },
          { header: "来源", cell: ({ row }) => row.original.application ?? "未绑定应用" },
          { header: "套餐", cell: ({ row }) => row.original.effectivePlan ?? "—" },
          { header: "库数", cell: ({ row }) => <span className="u-num">{row.original.kbCount}</span> },
          { header: "存储", cell: ({ row }) => <span className="u-num">{formatBytes(row.original.storageBytes)}</span> },
          { header: "本月检索", cell: ({ row }) => <span className="u-num">{row.original.searches}</span> },
          { header: "最后业务活动", cell: ({ row }) => row.original.lastActiveAt ?? "—" },
          { header: "状态", cell: ({ row }) => statusLabel(row.original.status) },
        ]}
      />
      <Pager total={data.total} />
    </div>
  );
}

export default function TenantsPage() {
  return (
    <Suspense fallback={<LoadState />}>
      <TenantsInner />
    </Suspense>
  );
}
