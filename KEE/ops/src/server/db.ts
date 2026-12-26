import "server-only";
import { Pool, type QueryResultRow } from "pg";
import { opsEnv } from "./env";
import { OpsError } from "./errors";

let pool: Pool | null = null;

export function getPool(): Pool {
  if (pool) return pool;
  const env = opsEnv();
  if (!env.databaseUrl) throw new OpsError(503, "DB_UNCONFIGURED", "未配置只读数据库连接");
  pool = new Pool({
    connectionString: env.databaseUrl,
    max: env.poolMax,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 10_000,
  });
  return pool;
}

export async function query<T extends QueryResultRow>(
  sql: string,
  params: unknown[] = [],
  timeoutMs = 5000,
): Promise<T[]> {
  const client = await getPool().connect().catch(() => {
    throw new OpsError(503, "DB_UNAVAILABLE", "数据库不可用，请重试");
  });
  try {
    await client.query("BEGIN READ ONLY");
    await client.query(`SET LOCAL statement_timeout = ${Number(timeoutMs)}`);
    const result = await client.query<T>(sql, params);
    await client.query("COMMIT");
    return result.rows;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore
    }
    const message = error instanceof Error ? error.message : "";
    if (message.includes("statement timeout") || message.includes("canceling statement")) {
      throw new OpsError(504, "QUERY_TIMEOUT", "查询超时，请缩小范围后重试");
    }
    if (message.includes("does not exist") || message.includes("kee_ops")) {
      throw new OpsError(503, "OPS_SCHEMA_MISSING", "运营视图尚未安装，请先执行 ops/sql");
    }
    throw new OpsError(503, "DB_UNAVAILABLE", "数据库查询失败，请重试");
  } finally {
    client.release();
  }
}

export async function pingSchema(): Promise<{ ok: boolean; migrationHint: string }> {
  const rows = await query<{ tenants: string }>("SELECT count(*)::text AS tenants FROM kee_ops.v_tenants");
  return { ok: true, migrationHint: rows[0]?.tenants ?? "0" };
}
