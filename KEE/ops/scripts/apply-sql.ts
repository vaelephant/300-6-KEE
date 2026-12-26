import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

const url = process.env.KEE_OPS_ADMIN_DATABASE_URL;
if (!url) {
  console.error("KEE_OPS_ADMIN_DATABASE_URL is required");
  process.exit(1);
}

const files = ["00_preflight.sql", "01_roles.sql", "02_views.sql", "03_snapshots.sql", "04_grants.sql"];

async function main() {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    for (const file of files) {
      const sql = readFileSync(path.join(process.cwd(), "sql", file), "utf8");
      await client.query(sql);
      if (file === "01_roles.sql") await client.query("GRANT kee_ops_owner TO CURRENT_USER");
      console.log(`applied ${file}`);
    }
    const db = await client.query<{ current_database: string }>("SELECT current_database()");
    const name = db.rows[0].current_database.replaceAll('"', "");
    await client.query(`GRANT CONNECT ON DATABASE ${name} TO kee_ops_reader`);
    await client.query(`GRANT CONNECT ON DATABASE ${name} TO kee_ops_refresh`);
    const sqlx = await client.query<{ version: string }>(
      `SELECT version::text FROM _sqlx_migrations ORDER BY version::bigint DESC LIMIT 1`,
    ).catch(() => ({ rows: [] as Array<{ version: string }> }));
    const custom = await client.query<{ filename: string }>(
      `SELECT filename FROM kee_ops_migrate_log ORDER BY filename DESC LIMIT 1`,
    ).catch(() => ({ rows: [] as Array<{ filename: string }> }));
    const version = sqlx.rows[0]?.version ?? custom.rows[0]?.filename ?? "unknown";
    await client.query("SET ROLE kee_ops_owner");
    await client.query(
      `INSERT INTO kee_ops.schema_meta(key, value, updated_at)
       VALUES ('migration_version', $1, now())
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()`,
      [version],
    );
    await client.query("RESET ROLE");
    if (process.env.KEE_OPS_READER_PASSWORD) {
      await client.query(`ALTER ROLE kee_ops_reader PASSWORD ${client.escapeLiteral(process.env.KEE_OPS_READER_PASSWORD)}`);
    }
    if (process.env.KEE_OPS_REFRESH_PASSWORD) {
      await client.query(`ALTER ROLE kee_ops_refresh PASSWORD ${client.escapeLiteral(process.env.KEE_OPS_REFRESH_PASSWORD)}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
