import { z } from "zod";
import { defaultRange, isRangeTooLong } from "./dates";

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PAGE_SIZES = [25, 50, 100] as const;
export const TENANT_SORTS = ["createdAt", "name", "searches", "storageBytes", "lastActiveAt"] as const;

export type ListFilters = {
  from: string;
  to: string;
  granularity: "day" | "week" | "month";
  orgId?: string;
  application?: string;
  status?: "normal" | "disabled" | "suspended";
  plan?: string;
  risk?: string;
  kbId?: string;
  kind?: string;
  channel?: "api" | "search" | "model";
  q?: string;
  sort: string;
  order: "asc" | "desc";
  page: number;
  pageSize: (typeof PAGE_SIZES)[number];
};

export function escapeLike(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

export function parseListFilters(input: Record<string, string | string[] | undefined>): ListFilters {
  const fallback = defaultRange();
  const raw = Object.fromEntries(
    Object.entries(input).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
  );
  const from = raw.from ?? fallback.from;
  const to = raw.to ?? fallback.to;
  if (!day.safeParse(from).success || !day.safeParse(to).success) {
    throw new Error("invalid date");
  }
  if (from > to) throw new Error("from must be on or before to");
  if (isRangeTooLong(from, to)) throw new Error("range exceeds 366 days");

  const pageSize = Number(raw.pageSize ?? "25");
  if (!PAGE_SIZES.includes(pageSize as (typeof PAGE_SIZES)[number])) {
    throw new Error("pageSize must be 25, 50 or 100");
  }
  const page = Number(raw.page ?? "1");
  if (!Number.isInteger(page) || page < 1) throw new Error("page must start at 1");

  const granularity = (raw.granularity ?? "day") as ListFilters["granularity"];
  if (!["day", "week", "month"].includes(granularity)) throw new Error("invalid granularity");

  if (raw.orgId && !uuid.safeParse(raw.orgId).success) throw new Error("invalid orgId");
  if (raw.kbId && !uuid.safeParse(raw.kbId).success) throw new Error("invalid kbId");
  if (raw.q && raw.q.length > 80) throw new Error("q too long");
  if (raw.status && !["normal", "disabled", "suspended"].includes(raw.status)) throw new Error("invalid status");
  if (raw.channel && !["api", "search", "model"].includes(raw.channel)) throw new Error("invalid channel");
  if (raw.risk && !["warn", "high", "reached", "closed_with_usage"].includes(raw.risk)) throw new Error("invalid risk");
  if (raw.kind && !["knowledge", "memory"].includes(raw.kind)) throw new Error("invalid kind");
  if (raw.sort && !TENANT_SORTS.includes(raw.sort as (typeof TENANT_SORTS)[number])) throw new Error("invalid sort");

  const sort = raw.sort && TENANT_SORTS.includes(raw.sort as (typeof TENANT_SORTS)[number]) ? raw.sort : "createdAt";
  const order = raw.order === "asc" ? "asc" : "desc";

  return {
    from,
    to,
    granularity,
    orgId: raw.orgId,
    application: raw.application,
    status: raw.status as ListFilters["status"],
    plan: raw.plan,
    risk: raw.risk,
    kbId: raw.kbId,
    kind: raw.kind,
    channel: raw.channel as ListFilters["channel"],
    q: raw.q,
    sort,
    order,
    page,
    pageSize: pageSize as ListFilters["pageSize"],
  };
}
