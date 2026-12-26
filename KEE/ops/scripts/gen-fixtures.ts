import { randomUUID } from "node:crypto";
import { Client } from "pg";

const url = process.env.KEE_OPS_ADMIN_DATABASE_URL;
if (!url) {
  console.error("KEE_OPS_ADMIN_DATABASE_URL is required");
  process.exit(1);
}

const ORG_A = "00000000-0000-4000-8000-0000000000a1";
const ORG_B = "00000000-0000-4000-8000-0000000000b2";
const ORG_C = "00000000-0000-4000-8000-0000000000c3";
const ORG_D = "00000000-0000-4000-8000-0000000000d4";
const ORG_E = "00000000-0000-4000-8000-0000000000e5";
const ORG_F = "00000000-0000-4000-8000-0000000000f6";
const ORG_G = "00000000-0000-4000-8000-0000000000a7";
const ORG_H = "00000000-0000-4000-8000-0000000000a8";
const ORGS = [ORG_A, ORG_B, ORG_C, ORG_D, ORG_E, ORG_F, ORG_G, ORG_H];

const WS_A1 = "00000000-0000-4000-8000-00000000a101";
const WS_A2 = "00000000-0000-4000-8000-00000000a102";
const KB_A1 = "00000000-0000-4000-8000-00000000a111";
const KB_A2 = "00000000-0000-4000-8000-00000000a112";
const KB_A3 = "00000000-0000-4000-8000-00000000a113";
const WS_B1 = "00000000-0000-4000-8000-00000000b201";
const KB_B1 = "00000000-0000-4000-8000-00000000b211";
const USER_A_SVC = "00000000-0000-4000-8000-00000000a001";
const USER_A_MEM = "00000000-0000-4000-8000-00000000a002";
const WS_D = "00000000-0000-4000-8000-00000000d401";
const KB_D = "00000000-0000-4000-8000-00000000d411";
const WS_G = "00000000-0000-4000-8000-00000000a701";
const KB_G = "00000000-0000-4000-8000-00000000a711";

function vectorLiteral(dims: number, fill = 0.01): string {
  return `[${Array.from({ length: dims }, () => fill).join(",")}]`;
}

async function insertEvent(
  client: Client,
  orgId: string,
  occurredAt: string,
  kind: string,
  label: string,
  status: number | null,
  elapsed: number | null,
  input = 0,
  output = 0,
  known = false,
) {
  await client.query(
    `INSERT INTO resource_events(id, org_id, occurred_at, kind, label, status, elapsed_ms, input_tokens, output_tokens, usage_known, plan, revision)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'legacy',1)`,
    [randomUUID(), orgId, occurredAt, kind, label, status, elapsed, input, output, known],
  );
}

async function insertDoc(
  client: Client,
  id: string,
  kbId: string,
  sha: string,
  status: string,
  opts: {
    tokens?: number | null;
    chunks?: number;
    size?: number;
    deleted?: boolean;
    purged?: boolean;
    contextLevel?: number;
    contextState?: string;
  } = {},
) {
  await client.query(
    `INSERT INTO documents(id, kb_id, filename, sha256, status, token_count, chunk_count, size_bytes, deleted_at, purged_at, context_level, context_state)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      id,
      kbId,
      `${sha}.txt`,
      sha,
      status,
      opts.tokens ?? null,
      opts.chunks ?? 0,
      opts.size ?? 100,
      opts.deleted ? "2026-12-10T00:00:00Z" : null,
      opts.purged ? "2026-12-11T00:00:00Z" : null,
      opts.contextLevel ?? 0,
      opts.contextState ?? "idle",
    ],
  );
}

async function main() {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(`DELETE FROM organizations WHERE id = ANY($1::uuid[])`, [ORGS]);

    await client.query(`INSERT INTO organizations(id, name, created_at) VALUES
      ($1, '同名组织', '2026-12-02T00:00:00+08'),
      ($2, '同名组织', '2026-11-01T00:00:00+08'),
      ($3, '时区边界组织', '2026-11-15T00:00:00+08'),
      ($4, '资产对账组织', '2026-12-03T00:00:00+08'),
      ($5, '过期专业版', '2026-10-01T00:00:00+08'),
      ($6, '覆盖完整版', '2026-10-01T00:00:00+08'),
      ($7, '增强加工组织', '2026-12-04T00:00:00+08'),
      ($8, '=公式租户', '2026-12-05T00:00:00+08')`, ORGS);

    await client.query(
      `INSERT INTO users(id, org_id, email, password_hash, display_name, is_admin) VALUES
       ($1,$2,'svc-a@example.test','!','服务账号A',false),
       ($3,$2,'member-a@example.test','!','成员A',false)`,
      [USER_A_SVC, ORG_A, USER_A_MEM],
    );
    await client.query(`INSERT INTO workspaces(id, org_id, name) VALUES
      ($1,$2,'A1'),($3,$2,'A2'),($4,$5,'B1'),($6,$7,'D1'),($8,$9,'G1')`, [
      WS_A1, ORG_A, WS_A2, WS_B1, ORG_B, WS_D, ORG_D, WS_G, ORG_G,
    ]);
    await client.query(
      `INSERT INTO knowledge_bases(id, workspace_id, name, kind, context_level) VALUES
       ($1,$2,'A-kb1','knowledge',0),
       ($3,$4,'A-kb2','knowledge',0),
       ($5,$4,'A-kb3','memory',0),
       ($6,$7,'B-kb1','knowledge',0),
       ($8,$9,'D-kb1','knowledge',0),
       ($10,$11,'G-kb1','knowledge',2)`,
      [KB_A1, WS_A1, KB_A2, WS_A2, KB_A3, KB_B1, WS_B1, KB_D, WS_D, KB_G, WS_G],
    );
    await client.query(
      `INSERT INTO managed_tenants(application, external_id, org_id, workspace_id, kb_id, service_id)
       VALUES ('bid', $1, $2, $3, $4, $5)`,
      ["00000000-0000-4000-8000-00000000ae01", ORG_A, WS_A1, KB_A1, USER_A_SVC],
    );

    for (let i = 0; i < 10; i += 1) {
      await insertEvent(client, ORG_A, "2026-12-10T04:00:00Z", "api", "GET /api/v1/kbs/{id}", i < 8 ? 200 : 500, 20 + i);
    }
    for (let i = 0; i < 3; i += 1) {
      await insertEvent(client, ORG_A, "2026-12-10T05:00:00Z", "search", KB_A1, 200, null);
    }
    await insertEvent(client, ORG_A, "2026-12-10T06:00:00Z", "model", "chat", 200, null, 100, 20, true);
    await insertEvent(client, ORG_A, "2026-12-10T06:05:00Z", "model", "chat", 200, null, 0, 0, false);

    await insertEvent(client, ORG_C, "2026-11-30T15:59:59Z", "search", KB_A1, 200, null);
    await insertEvent(client, ORG_C, "2026-11-30T16:00:00Z", "search", KB_A1, 200, null);
    await insertEvent(client, ORG_C, "2026-12-25T15:59:59Z", "search", KB_A1, 200, null);
    await insertEvent(client, ORG_C, "2026-12-25T16:00:00Z", "search", KB_A1, 200, null);

    const docs = {
      measured: "00000000-0000-4000-8000-00000000d501",
      unmeasured: "00000000-0000-4000-8000-00000000d502",
      failed: "00000000-0000-4000-8000-00000000d503",
      trash: "00000000-0000-4000-8000-00000000d504",
      purged: "00000000-0000-4000-8000-00000000d505",
    };
    await insertDoc(client, docs.measured, KB_D, "sha-measured", "ready", { tokens: 1200, chunks: 4, size: 400 });
    await insertDoc(client, docs.unmeasured, KB_D, "sha-unmeasured", "ready", { tokens: null, chunks: 2, size: 200 });
    await insertDoc(client, docs.failed, KB_D, "sha-failed", "failed", { size: 50 });
    await insertDoc(client, docs.trash, KB_D, "sha-trash", "ready", { tokens: 10, chunks: 1, size: 80, deleted: true });
    await insertDoc(client, docs.purged, KB_D, "sha-purged", "ready", { tokens: 10, chunks: 1, size: 80, deleted: true, purged: true });

    const liveDocs = [docs.measured, docs.unmeasured];
    let seq = 0;
    for (const docId of liveDocs) {
      const count = docId === docs.measured ? 4 : 2;
      for (let i = 0; i < count; i += 1) {
        seq += 1;
        const chunkId = `00000000-0000-4000-8000-00000000c5${String(seq).padStart(2, "0")}`;
        const context = seq <= 2;
        await client.query(
          `INSERT INTO chunks(id, kb_id, document_id, seq, text, char_start, char_end, embedding, context_embedding)
           VALUES ($1,$2,$3,$4,'chunk',$5,$6,$7::vector,$8::vector)`,
          [
            chunkId,
            KB_D,
            docId,
            i,
            i,
            i + 1,
            vectorLiteral(1024),
            context ? vectorLiteral(1024, 0.02) : null,
          ],
        );
      }
    }
    await client.query(
      `INSERT INTO chunks(id, kb_id, document_id, seq, text, char_start, char_end, embedding, superseded_at)
       VALUES ($1,$2,$3,0,'old',0,1,$4::vector,'2026-12-01T00:00:00Z')`,
      ["00000000-0000-4000-8000-00000000c599", KB_D, docs.measured, vectorLiteral(1024)],
    );

    await client.query(`UPDATE tenant_resources SET plan = 'pro', expires_at = '2026-12-01T00:00:00Z' WHERE org_id = $1`, [ORG_E]);
    await client.query(
      `UPDATE tenant_resources SET plan = 'pro', override_plan = 'full', expires_at = '2026-12-01T00:00:00Z' WHERE org_id = $1`,
      [ORG_F],
    );
    await client.query(`UPDATE tenant_resources SET plan = 'basic' WHERE org_id = $1`, [ORG_H]);
    await client.query(`UPDATE tenant_resources SET plan = 'legacy' WHERE org_id = $1`, [ORG_B]);
    await client.query(`UPDATE tenant_resources SET plan = 'pro' WHERE org_id = $1`, [ORG_D]);
    for (let i = 0; i < 800; i += 1) {
      await insertEvent(client, ORG_D, "2026-12-12T04:00:00Z", "search", KB_D, 200, null);
    }

    const gDocs = [
      ["00000000-0000-4000-8000-00000000a721", "g-ready", 2, "ready"],
      ["00000000-0000-4000-8000-00000000a722", "g-queued", 2, "queued"],
      ["00000000-0000-4000-8000-00000000a723", "g-failed", 2, "failed"],
      ["00000000-0000-4000-8000-00000000a724", "g-l1", 1, "ready"],
      ["00000000-0000-4000-8000-00000000a725", "memory:log", 0, "idle"],
    ] as const;
    for (const [id, sha, level, state] of gDocs) {
      await insertDoc(client, id, KB_G, sha, "ready", { tokens: 10, chunks: 1, contextLevel: level, contextState: state });
    }

    await client.query("COMMIT");
    console.log("fixtures inserted; daily rows come from triggers");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
