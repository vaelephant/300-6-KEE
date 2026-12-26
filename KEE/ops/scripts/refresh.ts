import { Client } from "pg";

const url = process.env.KEE_OPS_REFRESH_DATABASE_URL;
if (!url) {
  console.error("KEE_OPS_REFRESH_DATABASE_URL is required");
  process.exit(1);
}

async function refreshOne(client: Client, name: string, uniqueSql: string) {
  const populated = await client.query<{ ispopulated: boolean }>(
    `SELECT ispopulated FROM pg_matviews WHERE schemaname = 'kee_ops' AND matviewname = $1`,
    [name],
  );
  if (populated.rows[0]?.ispopulated) {
    await client.query(`REFRESH MATERIALIZED VIEW CONCURRENTLY kee_ops.${name}`);
  } else {
    await client.query(`REFRESH MATERIALIZED VIEW kee_ops.${name}`);
    await client.query(uniqueSql);
  }
}

async function main() {
  const client = new Client({ connectionString: url });
  await client.connect();
  const started = Date.now();
  try {
    await client.query("SELECT pg_advisory_lock(81317001)");
    await client.query("SET ROLE kee_ops_owner");
    await client.query("SET search_path = public, kee_ops");
    await client.query(
      `UPDATE kee_ops.refresh_runs SET last_attempt_at = now(), last_status = 'running'
        WHERE object_name IN ('mv_space', 'mv_vectors', 'mv_vector_kb')`,
    );
    await refreshOne(client, "mv_space", "CREATE UNIQUE INDEX IF NOT EXISTS mv_space_org_uidx ON kee_ops.mv_space (org_id)");
    await refreshOne(
      client,
      "mv_vectors",
      "CREATE UNIQUE INDEX IF NOT EXISTS mv_vectors_uidx ON kee_ops.mv_vectors (kb_id, vector_kind, dims)",
    );
    await refreshOne(client, "mv_vector_kb", "CREATE UNIQUE INDEX IF NOT EXISTS mv_vector_kb_uidx ON kee_ops.mv_vector_kb (kb_id)");
    await client.query(
      `UPDATE kee_ops.refresh_runs
          SET last_success_at = now(), last_duration_ms = $1, last_status = 'ok', last_error = NULL
        WHERE object_name IN ('mv_space', 'mv_vectors', 'mv_vector_kb')`,
      [Date.now() - started],
    );
    console.log(`refresh ok in ${Date.now() - started}ms`);
  } catch (error) {
    await client.query(
      `UPDATE kee_ops.refresh_runs SET last_status = 'error', last_error = 'refresh_failed' WHERE object_name IN ('mv_space', 'mv_vectors', 'mv_vector_kb')`,
    );
    throw error;
  } finally {
    try {
      await client.query("RESET ROLE");
      await client.query("SELECT pg_advisory_unlock(81317001)");
    } catch {
      // ignore
    }
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
