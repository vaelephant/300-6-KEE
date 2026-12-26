import { ok, withOps } from "@/server/http";
import { getContext } from "@/server/services";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withOps(request, "context", async ({ filters, requestId }) => {
    const data = await getContext(filters);
    return ok(data, { requestId, timezone: "Asia/Shanghai" });
  });
}
