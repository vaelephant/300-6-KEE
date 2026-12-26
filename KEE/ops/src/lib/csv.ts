const FORMULA = /^[=+\-@]/;

export function csvEscape(value: string): string {
  const guarded = FORMULA.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(guarded)) return `"${guarded.replaceAll('"', '""')}"`;
  return guarded;
}

export function toCsv(headers: string[], rows: string[][]): string {
  const lines = [headers.map(csvEscape).join(",")];
  for (const row of rows) lines.push(row.map((cell) => csvEscape(cell ?? "")).join(","));
  return `\uFEFF${lines.join("\n")}\n`;
}
