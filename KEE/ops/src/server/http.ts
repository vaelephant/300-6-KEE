import "server-only";
import { audit } from "./audit";
import { requireOpsAdmin, assertOrigin, type OpsAdmin } from "./auth";
import { jsonError, privateHeaders, OpsError } from "./errors";
import { parseListFilters, type ListFilters } from "@/lib/filters";

export async function withOps(
  request: Request,
  action: string,
  handler: (ctx: { admin: OpsAdmin; filters: ListFilters; requestId: string }) => Promise<Response>,
): Promise<Response> {
  const started = Date.now();
  const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
  let actorId: string | undefined;
  try {
    assertOrigin(request);
    const admin = await requireOpsAdmin(request);
    actorId = admin.userId;
    const url = new URL(request.url);
    const filters = parseListFilters(Object.fromEntries(url.searchParams.entries()));
    const response = await handler({ admin, filters, requestId });
    audit({
      requestId,
      actorId,
      action,
      scope: `${filters.from}:${filters.to}`,
      status: response.status,
      elapsedMs: Date.now() - started,
    });
    return response;
  } catch (error) {
    const status = error instanceof OpsError ? error.status : error instanceof Error && /invalid|must|exceeds|pageSize/.test(error.message) ? 400 : 500;
    const wrapped =
      error instanceof OpsError
        ? error
        : status === 400
          ? new OpsError(400, "BAD_REQUEST", error instanceof Error ? error.message : "参数错误")
          : error;
    const response = jsonError(wrapped, requestId);
    audit({
      requestId,
      actorId,
      action,
      status: response.status,
      elapsedMs: Date.now() - started,
    });
    return response;
  }
}

export function ok(data: unknown, meta: Record<string, unknown>) {
  return Response.json({ data, meta }, { headers: privateHeaders() });
}
