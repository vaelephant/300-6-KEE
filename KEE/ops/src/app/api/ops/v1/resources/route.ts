import { ok, withOps } from "@/server/http";
import { getResources } from "@/server/services";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withOps(request, "resources", async ({ filters, requestId }) => {
    const data = await getResources(filters);
    return ok(data, { requestId, timezone: "Asia/Shanghai" });
  });
}
