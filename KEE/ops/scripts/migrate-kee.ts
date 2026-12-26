import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

const url = process.env.KEE_OPS_ADMIN_DATABASE_URL;
if (!url) {
  console.error("KEE_OPS_ADMIN_DATABASE_URL is required");
  process.exit(1);
}

async function main() {
  const dir = path.resolve(process.cwd(), "../migrations");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS kee_ops_migrate_log (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    for (const file of files) {
      const seen = await client.query("SELECT 1 FROM kee_ops_migrate_log WHERE filename = $1", [file]);
      if (seen.rowCount) continue;
      const sql = readFileSync(path.join(dir, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO kee_ops_migrate_log(filename) VALUES ($1)", [file]);
        await client.query("COMMIT");
        console.log(`migrated ${file}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
