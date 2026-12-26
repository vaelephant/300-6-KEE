"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function Pager({ total }: { total: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const page = Number(params.get("page") ?? "1");
  const pageSize = Number(params.get("pageSize") ?? "25");
  const pages = Math.max(1, Math.ceil(Number(total) / pageSize));

  function go(nextPage: number, nextSize = pageSize) {
    const search = new URLSearchParams(params.toString());
    search.set("page", String(nextPage));
    search.set("pageSize", String(nextSize));
    router.push(`${pathname}?${search.toString()}`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--ink-2)]">
      <span>共 {total} 条</span>
      <button className="rounded-md border border-[var(--line)] px-2 py-1" disabled={page <= 1} onClick={() => go(page - 1)}>
        上一页
      </button>
      <span className="u-num">
        {page} / {pages}
      </span>
      <button className="rounded-md border border-[var(--line)] px-2 py-1" disabled={page >= pages} onClick={() => go(page + 1)}>
        下一页
      </button>
      {[25, 50, 100].map((size) => (
        <button
          key={size}
          className={`rounded-md border px-2 py-1 ${pageSize === size ? "bg-[var(--surface-2)]" : "border-[var(--line)]"}`}
          onClick={() => go(1, size)}
        >
          {size}
        </button>
      ))}
    </div>
  );
}
