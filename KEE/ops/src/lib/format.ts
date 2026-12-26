export function dash(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

export function formatBytes(value: string | null | undefined): string {
  if (value === null || value === undefined) return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GiB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(2)} MiB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${n} B`;
}

export function formatRatio(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

export function statusLabel(status: string): string {
  if (status === "disabled") return "平台停用";
  if (status === "suspended") return "应用暂停";
  return "正常";
}

export function riskLabel(risk: string): string {
  const map: Record<string, string> = {
    unlimited: "不限",
    closed: "未开放",
    closed_with_usage: "未开放（已有占用）",
    normal: "正常",
    warn: "提醒",
    high: "高风险",
    reached: "已达限",
  };
  return map[risk] ?? risk;
}
