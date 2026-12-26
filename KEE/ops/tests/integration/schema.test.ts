import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { parseListFilters } from "@/lib/filters";
import { csvEscape } from "@/lib/csv";

const reader = process.env.KEE_OPS_DATABASE_URL;
const admin = process.env.KEE_OPS_ADMIN_DATABASE_URL;

const ORG_A = "00000000-0000-4000-8000-0000000000a1";
const ORG_B = "00000000-0000-4000-8000-0000000000b2";
const ORG_C = "00000000-0000-4000-8000-0000000000c3";
const ORG_D = "00000000-0000-4000-8000-0000000000d4";
const ORG_E = "00000000-0000-4000-8000-0000000000e5";
const ORG_F = "00000000-0000-4000-8000-0000000000f6";
const KB_B1 = "00000000-0000-4000-8000-00000000b211";
const KB_D = "00000000-0000-4000-8000-00000000d411";
const KB_G = "00000000-0000-4000-8000-00000000a711";

async function withClient<T>(url: string | undefined, fn: (client: Client) => Promise<T>): Promise<T> {
  expect(url, "database URL must be set for integration tests").toBeTruthy();
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

describe("ops schema", () => {
  it("fails when the isolated database is unavailable", async () => {
    await withClient(reader, async (client) => {
      const tenants = await client.query("SELECT count(*)::int AS n FROM kee_ops.v_tenants");
      expect(tenants.rows[0].n).toBeGreaterThanOrEqual(0);
      await expect(client.query("SELECT 1 FROM public.users LIMIT 1")).rejects.toThrow();
      await expect(client.query("SELECT 1 FROM public.documents LIMIT 1")).rejects.toThrow();
      await expect(client.query("SELECT 1 FROM public.chunks LIMIT 1")).rejects.toThrow();
      await expect(client.query("SELECT 1 FROM public.llm_settings LIMIT 1")).rejects.toThrow();
    });
  });

  it("T01 keeps same-name organizations separate and attributes all of A libraries", async () => {
    await withClient(admin, async (client) => {
      const rows = await client.query(`SELECT org_id, name, application FROM kee_ops.v_tenants WHERE name = '同名组织' ORDER BY org_id`);
      expect(rows.rowCount).toBe(2);
      expect(rows.rows[0].org_id).not.toBe(rows.rows[1].org_id);
      const a = rows.rows.find((row) => row.org_id === ORG_A);
      const b = rows.rows.find((row) => row.org_id === ORG_B);
      expect(a?.application).toBe("bid");
      expect(b?.application).toBeNull();
      const kbs = await client.query(`SELECT count(*)::int AS n FROM kee_ops.v_kb_assets WHERE org_id = $1`, [ORG_A]);
      expect(kbs.rows[0].n).toBe(3);
      const mismatch = await client.query(`SELECT 1 FROM kee_ops.v_kb_assets WHERE org_id = $1 AND kb_id = $2`, [ORG_A, KB_B1]);
      expect(mismatch.rowCount).toBe(0);
      const dailyB = await client.query(`SELECT coalesce(sum(calls),0)::int AS calls FROM kee_ops.v_daily WHERE org_id = $1`, [ORG_B]);
      expect(dailyB.rows[0].calls).toBe(0);
    });
  });

  it("T02 keeps API, search and model counts separate", async () => {
    await withClient(admin, async (client) => {
      const daily = await client.query(
        `SELECT coalesce(sum(calls),0)::int AS calls, coalesce(sum(failed),0)::int AS failed,
                coalesce(sum(searches),0)::int AS searches, coalesce(sum(model_calls),0)::int AS model_calls,
                coalesce(sum(input_tokens),0)::int AS input_tokens, coalesce(sum(output_tokens),0)::int AS output_tokens,
                coalesce(sum(unknown_calls),0)::int AS unknown_calls
           FROM kee_ops.v_daily
          WHERE org_id = $1 AND day >= DATE '2026-12-01' AND day <= DATE '2026-12-25'`,
        [ORG_A],
      );
      expect(daily.rows[0]).toMatchObject({
        calls: 10,
        failed: 2,
        searches: 3,
        model_calls: 2,
        input_tokens: 100,
        output_tokens: 20,
        unknown_calls: 1,
      });
      const active = await client.query(
        `SELECT count(DISTINCT org_id)::int AS n FROM kee_ops.v_daily
          WHERE day >= DATE '2026-12-01' AND day <= DATE '2026-12-25'
            AND (searches + model_calls) > 0
            AND org_id IN ($1, $2)`,
        [ORG_A, ORG_B],
      );
      expect(active.rows[0].n).toBe(1);
    });
  });

  it("T03 includes only Shanghai-window events", async () => {
    await withClient(admin, async (client) => {
      const events = await client.query(
        `SELECT occurred_at FROM kee_ops.v_events
          WHERE org_id = $1
            AND occurred_at >= TIMESTAMPTZ '2026-12-01 00:00:00+08'
            AND occurred_at <  TIMESTAMPTZ '2026-12-26 00:00:00+08'
          ORDER BY occurred_at`,
        [ORG_C],
      );
      expect(events.rowCount).toBe(2);
      const daily = await client.query(
        `SELECT coalesce(sum(searches),0)::int AS searches FROM kee_ops.v_daily
          WHERE org_id = $1 AND day >= DATE '2026-12-01' AND day <= DATE '2026-12-25'`,
        [ORG_C],
      );
      expect(daily.rows[0].searches).toBe(2);
      const november = await client.query(
        `SELECT coalesce(sum(searches),0)::int AS searches FROM kee_ops.v_daily
          WHERE org_id = $1 AND day >= DATE '2026-11-01' AND day < DATE '2026-12-01'`,
        [ORG_C],
      );
      expect(november.rows[0].searches).toBe(1);
      const december = await client.query(
        `SELECT coalesce(sum(searches),0)::int AS searches FROM kee_ops.v_daily
          WHERE org_id = $1 AND day >= DATE '2026-12-01' AND day < DATE '2027-01-01'`,
        [ORG_C],
      );
      const quota = await client.query(`SELECT month_searches FROM kee_ops.v_limits WHERE org_id = $1`, [ORG_C]);
      expect(Number(quota.rows[0].month_searches)).toBe(december.rows[0].searches);
      expect(Number(quota.rows[0].month_searches)).toBeGreaterThanOrEqual(2);
    });
  });

  it("T04 reports library tokens, chunks and unmeasured documents", async () => {
    await withClient(admin, async (client) => {
      const row = await client.query(
        `SELECT ready_docs, unmeasured_docs, measured_tokens, library_chunks, unready_docs
           FROM kee_ops.v_kb_assets WHERE kb_id = $1`,
        [KB_D],
      );
      expect(row.rows[0]).toMatchObject({
        ready_docs: "2",
        unmeasured_docs: "1",
        measured_tokens: "1200",
        library_chunks: "6",
        unready_docs: "1",
      });
      const space = await client.query(`SELECT documents, trash_bytes FROM kee_ops.mv_space WHERE org_id = $1`, [ORG_D]);
      expect(Number(space.rows[0].documents)).toBeGreaterThanOrEqual(3);
      expect(Number(space.rows[0].trash_bytes)).toBeGreaterThan(0);
    });
  });

  it("T05 counts original and context vectors without historical chunks", async () => {
    await withClient(admin, async (client) => {
      const row = await client.query(
        `SELECT original_vectors, context_vectors, covered_chunks, active_chunks FROM kee_ops.mv_vector_kb WHERE kb_id = $1`,
        [KB_D],
      );
      expect(row.rows[0]).toMatchObject({
        original_vectors: "6",
        context_vectors: "2",
        covered_chunks: "6",
        active_chunks: "6",
      });
      const payload = await client.query(
        `SELECT coalesce(sum(payload_bytes),0)::int AS bytes FROM kee_ops.mv_vectors WHERE kb_id = $1`,
        [KB_D],
      );
      expect(payload.rows[0].bytes).toBe(32768);
    });
  });

  it("T06 applies expiry, override and quota thresholds", async () => {
    await withClient(admin, async (client) => {
      const expired = await client.query(`SELECT effective_plan FROM kee_ops.v_tenants WHERE org_id = $1`, [ORG_E]);
      const override = await client.query(`SELECT effective_plan FROM kee_ops.v_tenants WHERE org_id = $1`, [ORG_F]);
      const legacy = await client.query(`SELECT search_limit FROM kee_ops.v_limits WHERE org_id = $1`, [ORG_B]);
      const basic = await client.query(`SELECT search_limit, month_searches FROM kee_ops.v_limits WHERE org_id = $1`, [
        "00000000-0000-4000-8000-0000000000a8",
      ]);
      expect(expired.rows[0].effective_plan).toBe("basic");
      expect(override.rows[0].effective_plan).toBe("full");
      expect(legacy.rows[0].search_limit).toBeNull();
      expect(String(basic.rows[0].search_limit)).toBe("0");
      const usage = await client.query(`SELECT month_searches, search_limit FROM kee_ops.v_limits WHERE org_id = $1`, [ORG_D]);
      expect(Number(usage.rows[0].month_searches)).toBe(800);
      expect(Number(usage.rows[0].search_limit)).toBe(1000);
    });
  });

  it("T07 computes L2 coverage and excludes memory logs", async () => {
    await withClient(admin, async (client) => {
      const row = await client.query(
        `SELECT context_level, context_eligible, context_ready, context_queued, context_failed
           FROM kee_ops.v_kb_assets WHERE kb_id = $1`,
        [KB_G],
      );
      expect(row.rows[0]).toMatchObject({
        context_level: 2,
        context_eligible: "4",
        context_ready: "1",
        context_queued: "1",
        context_failed: "1",
      });
    });
  });

  it("T09 rejects illegal filters and formula names stay neutralized", async () => {
    expect(() => parseListFilters({ sort: "name;drop" })).toThrow(/sort/);
    expect(csvEscape("=CMD()")).toBe("'=CMD()");
    await withClient(reader, async (client) => {
      await expect(client.query("UPDATE public.tenant_resources SET plan = 'full'")).rejects.toThrow();
      await expect(client.query("CREATE TABLE kee_ops.should_fail(id int)")).rejects.toThrow();
    });
  });
});
