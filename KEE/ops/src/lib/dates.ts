const TZ = "Asia/Shanghai";

export function shanghaiDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function addDays(day: string, days: number): string {
  const utc = Date.parse(`${day}T00:00:00+08:00`) + days * 86_400_000;
  return shanghaiDay(new Date(utc));
}

export function dayCount(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00+08:00`);
  const end = Date.parse(`${to}T00:00:00+08:00`);
  return Math.round((end - start) / 86_400_000) + 1;
}

export function isRangeTooLong(from: string, to: string): boolean {
  return dayCount(from, to) > 366;
}

export function defaultRange(now = new Date()): { from: string; to: string } {
  const to = shanghaiDay(now);
  return { from: addDays(to, -29), to };
}

export function eventWindow(from: string, to: string): { startIso: string; endIso: string } {
  return {
    startIso: `${from}T00:00:00+08:00`,
    endIso: `${addDays(to, 1)}T00:00:00+08:00`,
  };
}

export type Granularity = "day" | "week" | "month";

export type SeriesPoint = {
  bucket: string;
  coverage: "value" | "zero" | "none";
  [key: string]: string | null;
};

function weekStart(day: string): string {
  const date = new Date(`${day}T00:00:00+08:00`);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(date);
  const map: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  return addDays(day, -(map[weekday] ?? 0));
}

function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

function buckets(from: string, to: string, granularity: Granularity): string[] {
  const out: string[] = [];
  if (granularity === "day") {
    for (let day = from; day <= to; day = addDays(day, 1)) out.push(day);
    return out;
  }
  if (granularity === "week") {
    for (let day = weekStart(from); day <= to; day = addDays(day, 7)) out.push(day);
    return out;
  }
  let cursor = monthStart(from);
  while (cursor <= to) {
    out.push(cursor);
    const [year, month] = cursor.split("-").map(Number);
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    cursor = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;
  }
  return out;
}

export function fillCalendar(
  from: string,
  to: string,
  granularity: Granularity,
  rows: Array<Record<string, string | null>>,
  coverageStart: string | null,
): SeriesPoint[] {
  const byBucket = new Map(rows.map((row) => [String(row.bucket), row]));
  return buckets(from, to, granularity).map((bucket) => {
    const existing = byBucket.get(bucket);
    if (existing) {
      return { ...existing, bucket, coverage: "value" } as SeriesPoint;
    }
    const bucketEnd =
      granularity === "week" ? addDays(bucket, 6) : granularity === "month" ? addDays(monthStart(addDays(bucket, 32)), -1) : bucket;
    if (coverageStart && bucketEnd < coverageStart) {
      return { bucket, searches: null, coverage: "none" };
    }
    return { bucket, searches: "0", coverage: "zero" };
  });
}

export function previousComparableRange(
  from: string,
  to: string,
  now = new Date(),
): { from: string; to: string } | null {
  const today = shanghaiDay(now);
  if (to >= today) return null;
  const length = dayCount(from, to);
  const prevTo = addDays(from, -1);
  return { from: addDays(prevTo, 1 - length), to: prevTo };
}

export function todayIncomplete(to: string, now = new Date()): boolean {
  return to === shanghaiDay(now);
}
