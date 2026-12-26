import "server-only";

export function audit(entry: {
  requestId: string;
  actorId?: string;
  action: string;
  scope?: string;
  rows?: number;
  status: number;
  elapsedMs: number;
}) {
  console.info(
    JSON.stringify({
      ts: new Date().toISOString(),
      requestId: entry.requestId,
      actorId: entry.actorId ?? null,
      action: entry.action,
      scope: entry.scope ?? null,
      rows: entry.rows ?? null,
      status: entry.status,
      elapsedMs: entry.elapsedMs,
    }),
  );
}
