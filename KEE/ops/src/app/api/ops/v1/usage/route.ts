import { ok, withOps } from "@/server/http";
import { getUsage } from "@/server/services";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withOps(request, "usage", async ({ filters, requestId }) => {
    const data = await getUsage(filters);
    return ok(data, { requestId, from: filters.from, to: filters.to, timezone: "Asia/Shanghai" });
  });
}
