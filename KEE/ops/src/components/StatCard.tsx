import { metricTitle } from "@/lib/metric-help";

export function StatCard({
  id,
  label,
  value,
  hint,
  href,
  range,
}: {
  id: string;
  label: string;
  value: string;
  hint?: string;
  href?: string;
  range?: { from?: string; to?: string; asOf?: string };
}) {
  const help = metricTitle(id, range);
  const body = (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
      <div className="text-xs text-[var(--ink-2)]" title={help ?? hint}>
        {label}
      </div>
      <div className="u-num mt-2 text-2xl">{value}</div>
      {hint ? <div className="mt-1 text-xs text-[var(--ink-2)]">{hint}</div> : null}
    </div>
  );
  return href ? <a href={href}>{body}</a> : body;
}
