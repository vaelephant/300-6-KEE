import "server-only";
import { query } from "./db";
import { OpsError } from "./errors";
import { opsEnv } from "./env";
import type { ListFilters } from "@/lib/filters";
import { escapeLike } from "@/lib/filters";
import { eventWindow, fillCalendar, todayIncomplete } from "@/lib/dates";
import {
  activeRate,
  asCount,
  contextCoverage,
  errorRate,
  formatSourceTokens,
  modelCoverage,
  quotaRisk,
  quotaRatio,
} from "@/lib/metrics";

function like(q?: string) {
  return q ? `%${escapeLike(q)}%` : null;
}

function seriesBucketSql(granularity: ListFilters["granularity"]): string {
  if (granularity === "week") return `(date_trunc('week', day::timestamp))::date::text`;
  if (granularity === "month") return `to_char(day, 'YYYY-MM-01')`;
  return `day::text`;
}

export async function getOverview(filters: ListFilters) {
  const window = eventWindow(filters.from, filters.to);
  const tenants = await query<{
    total: string;
    created: string;
  }>(
    `SELECT count(*)::text AS total,
            count(*) FILTER (WHERE created_at >= $1 AND created_at < $2)::text AS created
     FROM kee_ops.v_tenants`,
    [window.startIso, window.endIso],
  );
  const active = await query<{ active: string; denom: string }>(
    `SELECT
       (SELECT count(DISTINCT d.org_id)::text
          FROM kee_ops.v_daily d
          JOIN kee_ops.v_tenants t ON t.org_id = d.org_id
         WHERE d.day >= $1::date AND d.day <= $2::date
           AND (d.searches + d.model_calls) > 0
           AND t.created_at < $3) AS active,
       (SELECT count(*)::text FROM kee_ops.v_tenants WHERE created_at < $3) AS denom`,
    [filters.from, filters.to, window.endIso],
  );
  const month = await query<{ searches: string }>(
    `SELECT coalesce(sum(searches),0)::text AS searches
       FROM kee_ops.v_daily
      WHERE day >= date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai')::date
        AND day < (date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai') + interval '1 month')::date`,
  );
  const assets = await query<{ measured: string; unmeasured: string; ready: string }>(
    `SELECT coalesce(sum(measured_tokens),0)::text AS measured,
            coalesce(sum(unmeasured_docs),0)::text AS unmeasured,
            coalesce(sum(ready_docs),0)::text AS ready
       FROM kee_ops.v_kb_assets`,
  );
  const space = await query<{ bytes: string | null; snapped: string | null }>(
    `SELECT coalesce(sum(storage_bytes),0)::text AS bytes, max(snapped_at)::text AS snapped FROM kee_ops.mv_space`,
  );
  const bucket = seriesBucketSql(filters.granularity);
  const daily = await query<{ bucket: string; searches: string; model_calls: string; calls: string }>(
    `SELECT ${bucket} AS bucket,
            coalesce(sum(searches),0)::text AS searches,
            coalesce(sum(model_calls),0)::text AS model_calls,
            coalesce(sum(calls),0)::text AS calls
       FROM kee_ops.v_daily
      WHERE day >= $1::date AND day <= $2::date
      GROUP BY 1
      ORDER BY 1`,
    [filters.from, filters.to],
  );
  const coverage = await query<{ start: string | null }>(
    `SELECT min(day)::text AS start FROM kee_ops.v_daily`,
  );
  const applications = await query<{ application: string; tenants: string }>(
    `SELECT coalesce(application, '未绑定应用') AS application, count(*)::text AS tenants
       FROM kee_ops.v_tenants
      GROUP BY 1
      ORDER BY count(*) DESC, 1`,
  );
  const risks = await listRisks({ ...filters, page: 1, pageSize: 25 });
  const tokens = formatSourceTokens({
    measured: assets[0]?.measured ?? "0",
    unmeasured: assets[0]?.unmeasured ?? "0",
    readyDocs: assets[0]?.ready ?? "0",
  });
  const refresh = await query<{ last_success_at: string | null; stale: boolean }>(
    `SELECT last_success_at::text, stale FROM kee_ops.v_refresh WHERE object_name = 'mv_space'`,
  );
  const comparable = filters.to < new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
  return {
    snapshots: {
      tenants: tenants[0]?.total ?? "0",
      newTenants: tenants[0]?.created ?? "0",
      activeTenants: active[0]?.active ?? "0",
      activeRate: activeRate(Number(active[0]?.active ?? 0), Number(active[0]?.denom ?? 0)),
      monthSearches: month[0]?.searches ?? "0",
      sourceTokens: tokens.display,
      sourceTokenWarning: tokens.warning,
      billedStorage: space[0]?.bytes ?? null,
      spaceAsOf: space[0]?.snapped ?? refresh[0]?.last_success_at ?? null,
      spaceStale: refresh[0]?.stale ?? true,
      todayIncomplete: todayIncomplete(filters.to),
      comparablePeriod: comparable,
    },
    series: fillCalendar(
      filters.from,
      filters.to,
      filters.granularity,
      daily,
      opsEnv().meterCoverageStart ?? coverage[0]?.start ?? null,
    ),
    applications,
    risks: risks.items.slice(0, 10),
  };
}

export async function listTenants(filters: ListFilters, timeoutMs = 5000) {
  const params: unknown[] = [];
  const where: string[] = ["true"];
  if (filters.orgId) {
    params.push(filters.orgId);
    where.push(`t.org_id = $${params.length}`);
  }
  if (filters.application === "未绑定应用") where.push("t.application IS NULL");
  else if (filters.application) {
    params.push(filters.application);
    where.push(`t.application = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`t.status = $${params.length}`);
  }
  if (filters.plan) {
    params.push(filters.plan);
    where.push(`t.effective_plan = $${params.length}`);
  }
  const q = like(filters.q);
  if (q) {
    params.push(q);
    where.push(`(t.name ILIKE $${params.length} ESCAPE '\\' OR t.org_id::text ILIKE $${params.length} ESCAPE '\\')`);
  }
  if (filters.risk) {
    const risks = await listRisks(filters);
    const ids = [...new Set(risks.items.map((item) => item.orgId).filter(Boolean))] as string[];
    if (ids.length === 0) return { items: [], total: "0" };
    params.push(ids);
    where.push(`t.org_id = ANY($${params.length}::uuid[])`);
  }
  const sortMap: Record<string, string> = {
    createdAt: "t.created_at",
    name: "t.name",
    searches: "coalesce(l.month_searches,0)",
    storageBytes: "coalesce(l.storage_bytes,0)",
    lastActiveAt: "act.last_active",
  };
  const sort = sortMap[filters.sort] ?? "t.created_at";
  const order = filters.order === "asc" ? "ASC" : "DESC";
  const whereSql = where.join(" AND ");
  const count = await query<{ total: string }>(
    `SELECT count(*)::text AS total FROM kee_ops.v_tenants t WHERE ${whereSql}`,
    params,
    timeoutMs,
  );
  params.push(filters.pageSize, (filters.page - 1) * filters.pageSize);
  const items = await query<Record<string, string | null>>(
    `SELECT t.org_id::text AS "orgId", t.name, t.application, t.status, t.effective_plan AS "effectivePlan",
            t.member_count::text AS "memberCount",
            coalesce(l.bases, k.bases, 0)::text AS "kbCount",
            l.storage_bytes::text AS "storageBytes",
            coalesce(l.month_searches,0)::text AS searches,
            act.last_active::text AS "lastActiveAt",
            t.created_at::text AS "createdAt"
       FROM kee_ops.v_tenants t
       LEFT JOIN kee_ops.v_limits l ON l.org_id = t.org_id
       LEFT JOIN (
         SELECT org_id, count(*) AS bases FROM kee_ops.v_kb_assets GROUP BY org_id
       ) k ON k.org_id = t.org_id
       LEFT JOIN (
         SELECT org_id, max(occurred_at) AS last_active
           FROM kee_ops.v_events WHERE kind IN ('search', 'model')
          GROUP BY org_id
       ) act ON act.org_id = t.org_id
      WHERE ${whereSql}
      ORDER BY ${sort} ${order} NULLS LAST, t.org_id ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
    timeoutMs,
  );
  return { items, total: count[0]?.total ?? "0" };
}

export async function getTenant(orgId: string, filters: ListFilters) {
  const tenant = await query<Record<string, unknown>>(
    `SELECT * FROM kee_ops.v_tenants WHERE org_id = $1`,
    [orgId],
  );
  if (!tenant[0]) throw new OpsError(404, "NOT_FOUND", "租户不存在");
  const limits = await query<Record<string, unknown>>(`SELECT * FROM kee_ops.v_limits WHERE org_id = $1`, [orgId]);
  const kbs = await query<Record<string, unknown>>(
    `SELECT kb_id::text AS "kbId", kind, context_level AS "contextLevel",
            ready_docs::text AS "readyDocs", measured_tokens::text AS "measuredTokens",
            unmeasured_docs::text AS "unmeasuredDocs", library_chunks::text AS "libraryChunks"
       FROM kee_ops.v_kb_assets WHERE org_id = $1 ORDER BY kb_id`,
    [orgId],
  );
  const events = await query<Record<string, unknown>>(
    `SELECT id::text, occurred_at::text AS "occurredAt", kind, label, status, elapsed_ms AS "elapsedMs",
            input_tokens::text AS "inputTokens", output_tokens::text AS "outputTokens", usage_known AS "usageKnown"
       FROM kee_ops.v_events WHERE org_id = $1
       ORDER BY occurred_at DESC, id DESC LIMIT 50`,
    [orgId],
  );
  const series = await query<Record<string, string>>(
    `SELECT day::text AS bucket, searches::text, calls::text, model_calls::text AS "modelCalls"
       FROM kee_ops.v_daily WHERE org_id = $1 AND day >= $2::date AND day <= $3::date ORDER BY day`,
    [orgId, filters.from, filters.to],
  );
  return { tenant: tenant[0], limits: limits[0] ?? null, kbs, events, series };
}

export async function getKb(orgId: string, kbId: string) {
  const rows = await query<Record<string, unknown>>(
    `SELECT a.org_id::text AS "orgId", a.workspace_id::text AS "workspaceId", a.kb_id::text AS "kbId",
            a.kind, a.context_level AS "contextLevel",
            a.ready_docs::text AS "readyDocs", a.unready_docs::text AS "unreadyDocs",
            a.unmeasured_docs::text AS "unmeasuredDocs", a.measured_tokens::text AS "measuredTokens",
            a.library_chunks::text AS "libraryChunks",
            v.active_chunks::text AS "activeChunks", v.original_vectors::text AS "originalVectors",
            v.context_vectors::text AS "contextVectors", v.covered_chunks::text AS "coveredChunks",
            a.context_eligible::text AS "contextEligible", a.context_ready::text AS "contextReady",
            a.context_queued::text AS "contextQueued", a.context_running::text AS "contextRunning",
            a.context_failed::text AS "contextFailed", a.context_model AS "contextModel"
       FROM kee_ops.v_kb_assets a
       LEFT JOIN kee_ops.mv_vector_kb v ON v.kb_id = a.kb_id
      WHERE a.org_id = $1 AND a.kb_id = $2`,
    [orgId, kbId],
  );
  if (!rows[0]) throw new OpsError(404, "NOT_FOUND", "知识库不属于该租户或不存在");
  return rows[0];
}

export async function listAssets(filters: ListFilters, timeoutMs = 5000) {
  const params: unknown[] = [];
  const where: string[] = ["true"];
  if (filters.orgId) {
    params.push(filters.orgId);
    where.push(`a.org_id = $${params.length}`);
  }
  if (filters.kbId) {
    params.push(filters.kbId);
    where.push(`a.kb_id = $${params.length}`);
  }
  if (filters.kind) {
    params.push(filters.kind);
    where.push(`a.kind = $${params.length}`);
  }
  const count = await query<{ total: string }>(
    `SELECT count(*)::text AS total FROM kee_ops.v_kb_assets a WHERE ${where.join(" AND ")}`,
    params,
    timeoutMs,
  );
  params.push(filters.pageSize, (filters.page - 1) * filters.pageSize);
  const items = await query<Record<string, unknown>>(
    `SELECT a.org_id::text AS "orgId", a.kb_id::text AS "kbId", a.kind, a.context_level AS "contextLevel",
            a.ready_docs::text AS "readyDocs", a.unready_docs::text AS "unreadyDocs",
            a.unmeasured_docs::text AS "unmeasuredDocs", a.measured_tokens::text AS "measuredTokens",
            a.library_chunks::text AS "libraryChunks",
            v.active_chunks::text AS "activeChunks",
            v.original_vectors::text AS "originalVectors",
            v.context_vectors::text AS "contextVectors",
            v.covered_chunks::text AS "coveredChunks"
       FROM kee_ops.v_kb_assets a
       LEFT JOIN kee_ops.mv_vector_kb v ON v.kb_id = a.kb_id
      WHERE ${where.join(" AND ")}
      ORDER BY a.org_id, a.kb_id
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
    timeoutMs,
  );
  const vectors = await query<Record<string, unknown>>(
    `SELECT kb_id::text AS "kbId", vector_kind AS "vectorKind", dims, vectors::text, payload_bytes::text AS "payloadBytes"
       FROM kee_ops.mv_vectors
      ORDER BY kb_id, vector_kind, dims`,
    [],
    timeoutMs,
  );
  return {
    items: items.map((item) => ({
      ...item,
      chunkMismatch: item.libraryChunks !== item.activeChunks && item.activeChunks != null,
    })),
    vectors,
    total: count[0]?.total ?? "0",
    note: "文库卡使用 documents.chunk_count；实际条数使用未取代切片。两者不等只展示差异，不自动修复。",
  };
}

export async function getUsage(filters: ListFilters) {
  const channel = filters.channel ?? "api";
  const window = eventWindow(filters.from, filters.to);
  if (channel === "api") {
    const totals = await query<{ calls: string; failed: string }>(
      `SELECT coalesce(sum(calls),0)::text AS calls, coalesce(sum(failed),0)::text AS failed
         FROM kee_ops.v_daily WHERE day >= $1::date AND day <= $2::date
           AND ($3::uuid IS NULL OR org_id = $3)`,
      [filters.from, filters.to, filters.orgId ?? null],
    );
    const latency = await query<{ samples: string; p50: string | null; p95: string | null }>(
      `SELECT count(*)::text AS samples,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms)::text AS p50,
              percentile_cont(0.95) WITHIN GROUP (ORDER BY elapsed_ms)::text AS p95
         FROM kee_ops.v_events
        WHERE kind = 'api' AND elapsed_ms IS NOT NULL
          AND occurred_at >= $1 AND occurred_at < $2
          AND ($3::uuid IS NULL OR org_id = $3)`,
      [window.startIso, window.endIso, filters.orgId ?? null],
    );
    const routes = await query<Record<string, string>>(
      `SELECT label, count(*)::text AS calls,
              count(*) FILTER (WHERE status >= 400)::text AS failed
         FROM kee_ops.v_events
        WHERE kind = 'api' AND occurred_at >= $1 AND occurred_at < $2
          AND ($3::uuid IS NULL OR org_id = $3)
        GROUP BY label ORDER BY count(*) DESC LIMIT 20`,
      [window.startIso, window.endIso, filters.orgId ?? null],
    );
    const searchRoute = await query<{ samples: string; p50: string | null; p95: string | null }>(
      `SELECT count(*)::text AS samples,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms)::text AS p50,
              percentile_cont(0.95) WITHIN GROUP (ORDER BY elapsed_ms)::text AS p95
         FROM kee_ops.v_events
        WHERE kind = 'api' AND elapsed_ms IS NOT NULL
          AND label LIKE 'POST %/search%'
          AND occurred_at >= $1 AND occurred_at < $2
          AND ($3::uuid IS NULL OR org_id = $3)`,
      [window.startIso, window.endIso, filters.orgId ?? null],
    );
    return {
      channel,
      calls: totals[0]?.calls ?? "0",
      failed: totals[0]?.failed ?? "0",
      errorRate: errorRate(totals[0]?.calls ?? "0", totals[0]?.failed ?? "0"),
      samples: latency[0]?.samples ?? "0",
      p50: latency[0]?.p50 ?? null,
      p95: latency[0]?.p95 ?? null,
      searchRoute: searchRoute[0] ?? { samples: "0", p50: null, p95: null },
      routes,
    };
  }
  if (channel === "search") {
    const totals = await query<{ searches: string }>(
      `SELECT coalesce(sum(searches),0)::text AS searches
         FROM kee_ops.v_daily WHERE day >= $1::date AND day <= $2::date
           AND ($3::uuid IS NULL OR org_id = $3)`,
      [filters.from, filters.to, filters.orgId ?? null],
    );
    const ranks = await query<Record<string, string>>(
      `SELECT e.org_id::text AS "orgId",
              CASE WHEN a.kb_id IS NULL THEN '历史库' ELSE e.label END AS "kbId",
              count(*)::text AS searches
         FROM kee_ops.v_events e
         LEFT JOIN kee_ops.v_kb_assets a ON a.org_id = e.org_id AND a.kb_id::text = e.label
        WHERE e.kind = 'search' AND e.occurred_at >= $1 AND e.occurred_at < $2
          AND ($3::uuid IS NULL OR e.org_id = $3)
        GROUP BY 1, 2
        ORDER BY count(*) DESC
        LIMIT 20`,
      [window.startIso, window.endIso, filters.orgId ?? null],
    );
    return { channel, searches: totals[0]?.searches ?? "0", ranks, note: "检索准入次数含空命中与翻页，不能据此计算命中率。" };
  }
  const totals = await query<{
    model_calls: string;
    input_tokens: string;
    output_tokens: string;
    unknown_calls: string;
  }>(
    `SELECT coalesce(sum(model_calls),0)::text AS model_calls,
            coalesce(sum(input_tokens),0)::text AS input_tokens,
            coalesce(sum(output_tokens),0)::text AS output_tokens,
            coalesce(sum(unknown_calls),0)::text AS unknown_calls
       FROM kee_ops.v_daily WHERE day >= $1::date AND day <= $2::date
         AND ($3::uuid IS NULL OR org_id = $3)`,
    [filters.from, filters.to, filters.orgId ?? null],
  );
  const labels = await query<Record<string, string>>(
    `SELECT coalesce(nullif(label, ''), '未分类') AS label,
            count(*)::text AS calls,
            coalesce(sum(input_tokens) FILTER (WHERE usage_known),0)::text AS "inputTokens",
            coalesce(sum(output_tokens) FILTER (WHERE usage_known),0)::text AS "outputTokens",
            count(*) FILTER (WHERE NOT usage_known)::text AS "unknownCalls"
       FROM kee_ops.v_events
      WHERE kind = 'model' AND occurred_at >= $1 AND occurred_at < $2
        AND ($3::uuid IS NULL OR org_id = $3)
      GROUP BY 1 ORDER BY count(*) DESC LIMIT 20`,
    [window.startIso, window.endIso, filters.orgId ?? null],
  );
  const coverage = modelCoverage(totals[0]?.model_calls ?? "0", totals[0]?.unknown_calls ?? "0");
  return {
    channel: "model",
    modelCalls: totals[0]?.model_calls ?? "0",
    inputTokens: totals[0]?.input_tokens ?? "0",
    outputTokens: totals[0]?.output_tokens ?? "0",
    unknownCalls: totals[0]?.unknown_calls ?? "0",
    coverage: coverage.coverage,
    incomplete: coverage.incomplete,
    labels: labels.map((row) => ({ ...row, classified: "未分类" })),
    note: "现有 label 不能可靠区分 Embedding、LLM、重排与供应商，未配置映射时标未分类。",
  };
}

export async function listEvents(filters: ListFilters, cursor?: string) {
  const window = eventWindow(filters.from, filters.to);
  const params: unknown[] = [window.startIso, window.endIso];
  const where = [`occurred_at >= $1`, `occurred_at < $2`];
  if (filters.orgId) {
    params.push(filters.orgId);
    where.push(`org_id = $${params.length}`);
  }
  if (filters.channel) {
    params.push(filters.channel);
    where.push(`kind = $${params.length}`);
  }
  if (cursor) {
    params.push(cursor);
    where.push(`(occurred_at, id) < (SELECT occurred_at, id FROM kee_ops.v_events WHERE id = $${params.length}::uuid)`);
  }
  params.push(filters.pageSize);
  const items = await query<Record<string, unknown>>(
    `SELECT id::text, org_id::text AS "orgId", occurred_at::text AS "occurredAt", kind, label, status,
            elapsed_ms AS "elapsedMs", input_tokens::text AS "inputTokens", output_tokens::text AS "outputTokens",
            usage_known AS "usageKnown", plan, revision::text
       FROM kee_ops.v_events
      WHERE ${where.join(" AND ")}
      ORDER BY occurred_at DESC, id DESC
      LIMIT $${params.length}`,
    params,
  );
  return { items, nextCursor: items.length === filters.pageSize ? String(items[items.length - 1]?.id ?? "") : null };
}

async function loadLimits() {
  return query<Record<string, string | null>>(
    `SELECT org_id::text AS "orgId", effective_plan AS "effectivePlan",
            storage_limit::text AS "storageLimit", document_limit::text AS "documentLimit",
            base_limit::text AS "baseLimit", search_limit::text AS "searchLimit",
            storage_bytes::text AS "storageBytes", documents::text, bases::text,
            trash_bytes::text AS "trashBytes", month_searches::text AS "monthSearches",
            active_leases::text AS "activeLeases", expires_at::text AS "expiresAt",
            space_snapped_at::text AS "spaceSnappedAt",
            space_history_mismatch::text AS "spaceHistoryMismatch"
       FROM kee_ops.v_limits`,
  );
}

export async function listRisks(filters: ListFilters) {
  const rows = await loadLimits();
  const items = [];
  for (const row of rows) {
    if (filters.orgId && row.orgId !== filters.orgId) continue;
    const checks = [
      ["storage", row.storageLimit, row.storageBytes ?? "0"],
      ["documents", row.documentLimit, row.documents ?? "0"],
      ["bases", row.baseLimit, row.bases ?? "0"],
      ["searches", row.searchLimit, row.monthSearches ?? "0"],
    ] as const;
    for (const [resource, limit, used] of checks) {
      const risk = quotaRisk(limit, used);
      if (risk === "warn" || risk === "high" || risk === "reached" || risk === "closed_with_usage") {
        items.push({
          orgId: row.orgId,
          resource,
          limit,
          used,
          ratio: quotaRatio(limit, used),
          risk,
        });
      }
    }
  }
  if (filters.risk) {
    return { items: items.filter((item) => item.risk === filters.risk), total: String(items.filter((item) => item.risk === filters.risk).length) };
  }
  return { items, total: String(items.length) };
}

export async function getResources(filters: ListFilters) {
  const plans = await query<{ plan: string; tenants: string; name: string | null }>(
    `SELECT coalesce(t.effective_plan, 'unknown') AS plan,
            coalesce(t.effective_plan_name, t.effective_plan, 'unknown') AS name,
            count(*)::text AS tenants
       FROM kee_ops.v_tenants t
      GROUP BY 1, 2
      ORDER BY 1`,
  );
  const limits = await loadLimits();
  const risks = await listRisks(filters);
  const expiring = await query<Record<string, string>>(
    `SELECT org_id::text AS "orgId", name, expires_at::text AS "expiresAt",
            assigned_plan AS "assignedPlan", override_plan AS "overridePlan",
            effective_plan AS "effectivePlan"
       FROM kee_ops.v_tenants
      WHERE expires_at IS NOT NULL
      ORDER BY expires_at`,
  );
  const now = Date.now();
  const inDays = (iso: string, days: number) => {
    const ts = Date.parse(iso);
    return ts >= now && ts <= now + days * 86_400_000;
  };
  const billed = limits.reduce(
    (acc, row) => {
      acc.storage += Number(row.storageBytes ?? 0);
      acc.trash += Number(row.trashBytes ?? 0);
      acc.leases += Number(row.activeLeases ?? 0);
      return acc;
    },
    { storage: 0, trash: 0, leases: 0 },
  );
  return {
    plans,
    billedStorage: String(billed.storage),
    trashBytes: String(billed.trash),
    activeLeases: String(billed.leases),
    limits,
    risks: risks.items,
    riskTenants: new Set(risks.items.map((item) => item.orgId)).size,
    expiring7: expiring.filter((row) => inDays(row.expiresAt, 7)),
    expiring30: expiring.filter((row) => inDays(row.expiresAt, 30)),
    expired: expiring.filter((row) => Date.parse(row.expiresAt) < now),
    note: "只读。编辑套餐请回到 KEE 原后台。计费空间含回收站，不是物理磁盘占用。",
  };
}

export async function getContext(filters: ListFilters) {
  const levels = await query<{ level: string; kbs: string }>(
    `SELECT context_level::text AS level, count(*)::text AS kbs FROM kee_ops.v_kb_assets GROUP BY 1 ORDER BY 1`,
  );
  const params: unknown[] = [];
  const where = ["true"];
  if (filters.orgId) {
    params.push(filters.orgId);
    where.push(`org_id = $${params.length}`);
  }
  if (filters.kbId) {
    params.push(filters.kbId);
    where.push(`kb_id = $${params.length}`);
  }
  const rows = await query<Record<string, string>>(
    `SELECT org_id::text AS "orgId", kb_id::text AS "kbId", context_level::text AS "contextLevel",
            context_eligible::text AS eligible, context_ready::text AS ready,
            context_queued::text AS queued, context_running::text AS running, context_failed::text AS failed,
            context_model AS "contextModel"
       FROM kee_ops.v_kb_assets
      WHERE ${where.join(" AND ")}
      ORDER BY context_failed DESC, kb_id`,
    params,
  );
  const items = rows.map((row) => {
    const eligible = Number(row.eligible);
    const ready = Number(row.ready);
    const queued = Number(row.queued);
    const running = Number(row.running);
    const failed = Number(row.failed);
    const coverage = contextCoverage({ ready, eligible, level: Number(row.contextLevel) });
    return {
      orgId: row.orgId,
      kbId: row.kbId,
      contextLevel: row.contextLevel,
      eligible: row.eligible,
      ready: row.ready,
      queued: row.queued,
      running: row.running,
      failed: row.failed,
      contextModel: row.contextModel,
      coverage: coverage.coverage,
      coverageLabel: coverage.label,
      backfill: Math.max(eligible - ready - queued - running - failed, 0),
    };
  });
  const totals = items.reduce(
    (acc, row) => {
      if (Number(row.contextLevel) > 0) {
        acc.ready += Number(row.ready);
        acc.eligible += Number(row.eligible);
      }
      return acc;
    },
    { ready: 0, eligible: 0 },
  );
  return {
    levels,
    items,
    coverage: contextCoverage({ ready: totals.ready, eligible: totals.eligible, level: 1 }).coverage,
    note: "评测记录保留在原后台浏览器页面，P0 不展示全平台 Recall@5。",
  };
}

export async function getSystem() {
  const refresh = await query<Record<string, unknown>>(`SELECT * FROM kee_ops.v_refresh ORDER BY object_name`);
  const meta = await query<{ value: string }>(`SELECT value FROM kee_ops.v_meta WHERE key = 'migration_version'`);
  const quality = await query<{ unmeasured: string; unknown: string }>(
    `SELECT
       (SELECT coalesce(sum(unmeasured_docs),0)::text FROM kee_ops.v_kb_assets) AS unmeasured,
       (SELECT coalesce(sum(unknown_calls),0)::text FROM kee_ops.v_daily) AS unknown`,
  );
  return {
    database: "ok",
    views: "kee_ops",
    migrationVersion: meta[0]?.value ?? null,
    refresh,
    unmeasuredDocuments: quality[0]?.unmeasured ?? "0",
    unknownModelCalls: quality[0]?.unknown ?? "0",
  };
}

export { asCount };
