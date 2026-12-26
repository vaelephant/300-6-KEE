import { Client } from "pg";

const url = process.env.KEE_OPS_DATABASE_URL;
if (!url) {
  console.error("KEE_OPS_DATABASE_URL is required");
  process.exit(1);
}

const forbidden = [
  "SELECT 1 FROM public.users LIMIT 1",
  "SELECT 1 FROM public.documents LIMIT 1",
  "SELECT 1 FROM public.chunks LIMIT 1",
  "SELECT 1 FROM public.llm_settings LIMIT 1",
];

async function main() {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("SELECT count(*) FROM kee_ops.v_tenants");
    for (const sql of forbidden) {
      try {
        await client.query(sql);
        throw new Error(`reader unexpectedly succeeded: ${sql}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (message.includes("unexpectedly succeeded")) throw error;
      }
    }
    console.log("readonly grants ok");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
