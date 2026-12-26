import { ok, withOps } from "@/server/http";
import { listAssets } from "@/server/services";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withOps(request, "assets", async ({ filters, requestId }) => {
    const data = await listAssets(filters);
    return ok(data, {
      requestId,
      page: filters.page,
      pageSize: filters.pageSize,
      total: data.total,
      timezone: "Asia/Shanghai",
    });
  });
}
