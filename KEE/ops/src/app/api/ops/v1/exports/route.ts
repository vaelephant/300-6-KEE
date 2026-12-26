import { audit } from "@/server/audit";
import { assertOrigin, requireOpsAdmin } from "@/server/auth";
import { jsonError, OpsError, privateHeaders } from "@/server/errors";
import { parseListFilters } from "@/lib/filters";
import { buildExport } from "@/server/export";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const started = Date.now();
  const requestId = crypto.randomUUID();
  let actorId: string | undefined;
  try {
    assertOrigin(request);
    const admin = await requireOpsAdmin(request);
    actorId = admin.userId;
    const body = (await request.json()) as { report?: string; filters?: Record<string, string>; columns?: string[] };
    if (!body.report) throw new OpsError(400, "BAD_REQUEST", "缺少 report");
    const filters = parseListFilters(body.filters ?? {});
    const exported = await buildExport(body.report as "tenants" | "assets" | "usage" | "risks", filters, body.columns);
    audit({
      requestId,
      actorId,
      action: "export",
      scope: body.report,
      rows: exported.rows,
      status: 200,
      elapsedMs: Date.now() - started,
    });
    return new Response(exported.csv, {
      headers: {
        ...privateHeaders(),
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${exported.filename}"`,
      },
    });
  } catch (error) {
    const wrapped =
      error instanceof OpsError
        ? error
        : error instanceof Error && /invalid|must|exceeds|pageSize/.test(error.message)
          ? new OpsError(400, "BAD_REQUEST", error.message)
          : error;
    const response = jsonError(wrapped, requestId);
    audit({ requestId, actorId, action: "export", status: response.status, elapsedMs: Date.now() - started });
    return response;
  }
}
