import { ok, withOps } from "@/server/http";
import { getKb } from "@/server/services";
import { OpsError } from "@/server/errors";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ orgId: string; kbId: string }> },
) {
  const { orgId, kbId } = await context.params;
  return withOps(request, "tenants.kb", async ({ requestId }) => {
    if (!/^[0-9a-f-]{36}$/i.test(orgId) || !/^[0-9a-f-]{36}$/i.test(kbId)) {
      throw new OpsError(400, "BAD_REQUEST", "无效 ID");
    }
    const data = await getKb(orgId, kbId);
    return ok(data, { requestId, timezone: "Asia/Shanghai" });
  });
}
