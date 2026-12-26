import { ok, withOps } from "@/server/http";
import { listTenants } from "@/server/services";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withOps(request, "tenants.list", async ({ filters, requestId }) => {
    const data = await listTenants(filters);
    return ok(data, {
      requestId,
      from: filters.from,
      to: filters.to,
      timezone: "Asia/Shanghai",
      page: filters.page,
      pageSize: filters.pageSize,
      total: data.total,
    });
  });
}
