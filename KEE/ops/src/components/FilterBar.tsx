"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { defaultRange } from "@/lib/dates";

const PRESETS = [
  { id: "today", label: "今日" },
  { id: "yesterday", label: "昨日" },
  { id: "7", label: "7 日" },
  { id: "30", label: "30 日" },
  { id: "90", label: "90 日" },
] as const;

function shift(days: number) {
  const today = defaultRange().to;
  const date = new Date(`${today}T00:00:00+08:00`);
  date.setTime(date.getTime() + days * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(date);
}

export function FilterBar() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const fallback = defaultRange();
  const from = params.get("from") ?? fallback.from;
  const to = params.get("to") ?? fallback.to;
  const granularity = params.get("granularity") ?? "day";

  function update(next: Record<string, string>) {
    const search = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(next)) search.set(key, value);
    search.set("page", "1");
    router.push(`${pathname}?${search.toString()}`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-[var(--surface)] px-6 py-3 text-sm">
      {PRESETS.map((preset) => (
        <button
          key={preset.id}
          className="rounded-md border border-[var(--line)] px-2 py-1"
          onClick={() => {
            const today = defaultRange().to;
            if (preset.id === "today") update({ from: today, to: today });
            else if (preset.id === "yesterday") update({ from: shift(-1), to: shift(-1) });
            else update({ from: shift(1 - Number(preset.id)), to: today });
          }}
        >
          {preset.label}
        </button>
      ))}
      <input
        type="date"
        value={from}
        aria-label="开始日期"
        className="rounded-md border border-[var(--line)] bg-transparent px-2 py-1"
        onChange={(event) => update({ from: event.target.value, to })}
      />
      <input
        type="date"
        value={to}
        aria-label="结束日期"
        className="rounded-md border border-[var(--line)] bg-transparent px-2 py-1"
        onChange={(event) => update({ from, to: event.target.value })}
      />
      <select
        value={granularity}
        aria-label="趋势粒度"
        className="rounded-md border border-[var(--line)] bg-transparent px-2 py-1"
        onChange={(event) => update({ granularity: event.target.value })}
      >
        <option value="day">按日</option>
        <option value="week">按周</option>
        <option value="month">按月</option>
      </select>
      <button className="rounded-md border border-[var(--line)] px-2 py-1" onClick={() => window.dispatchEvent(new Event("kee-ops-reload"))}>
        刷新
      </button>
    </div>
  );
}
