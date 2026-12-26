import { ok, withOps } from "@/server/http";
import { listEvents } from "@/server/services";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withOps(request, "events", async ({ filters, requestId }) => {
    const cursor = new URL(request.url).searchParams.get("cursor") ?? undefined;
    const data = await listEvents(filters, cursor);
    return ok(data, { requestId, from: filters.from, to: filters.to, timezone: "Asia/Shanghai" });
  });
}
