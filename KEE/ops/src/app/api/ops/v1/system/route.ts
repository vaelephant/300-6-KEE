import { ok, withOps } from "@/server/http";
import { getSystem } from "@/server/services";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withOps(request, "system", async ({ requestId }) => {
    const data = await getSystem();
    return ok(data, { requestId, timezone: "Asia/Shanghai", asOf: new Date().toISOString() });
  });
}
