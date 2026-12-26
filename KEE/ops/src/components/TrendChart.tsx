"use client";

import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export function TrendChart({
  data,
  series,
}: {
  data: Array<Record<string, string | null>>;
  series: Array<{ key: string; name: string }>;
}) {
  const rows = data.map((row) => ({
    ...row,
    ...Object.fromEntries(series.map((item) => [item.key, row[item.key] == null ? null : Number(row[item.key])])),
  }));
  return (
    <div className="h-64 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows}>
          <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip />
          {series.map((item) => (
            <Line key={item.key} type="monotone" dataKey={item.key} name={item.name} stroke="currentColor" dot={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
      <table className="sr-only">
        <caption>趋势数据表</caption>
        <tbody>
          {data.map((row) => (
            <tr key={String(row.bucket)}>
              <td>{row.bucket}</td>
              {series.map((item) => (
                <td key={item.key}>{row[item.key] ?? "无数据"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
