import { ok, withOps } from "@/server/http";
import { getOverview } from "@/server/services";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withOps(request, "overview", async ({ filters, requestId }) => {
    const data = await getOverview(filters);
    return ok(data, {
      requestId,
      from: filters.from,
      to: filters.to,
      timezone: "Asia/Shanghai",
      asOf: new Date().toISOString(),
    });
  });
}
