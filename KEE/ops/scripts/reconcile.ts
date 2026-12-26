import { Client } from "pg";

const url = process.env.KEE_OPS_ADMIN_DATABASE_URL;
if (!url) {
  console.error("KEE_OPS_ADMIN_DATABASE_URL is required");
  process.exit(1);
}

async function main() {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const tenants = await client.query(
      `SELECT o.id, o.name, t.application, a.code,
              coalesce(u.searches,0) AS searches
         FROM organizations o
         LEFT JOIN managed_tenants t ON t.org_id = o.id
         LEFT JOIN active_resources a ON a.org_id = o.id
         LEFT JOIN (
           SELECT org_id, sum(searches) AS searches
             FROM resource_daily
            WHERE day >= date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai')::date
            GROUP BY org_id
         ) u ON u.org_id = o.id
         ORDER BY o.created_at
         LIMIT 20`,
    );
    console.log(JSON.stringify({ sample: tenants.rows, note: "抽取至少 3 个不同套餐组织与原后台对账" }, null, 2));
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
