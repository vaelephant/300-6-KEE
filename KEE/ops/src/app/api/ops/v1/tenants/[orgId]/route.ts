import { ok, withOps } from "@/server/http";
import { getTenant } from "@/server/services";
import { OpsError } from "@/server/errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await context.params;
  return withOps(request, "tenants.detail", async ({ filters, requestId }) => {
    if (!/^[0-9a-f-]{36}$/i.test(orgId)) throw new OpsError(400, "BAD_REQUEST", "无效租户 ID");
    const data = await getTenant(orgId, filters);
    return ok(data, { requestId, from: filters.from, to: filters.to, timezone: "Asia/Shanghai" });
  });
}
