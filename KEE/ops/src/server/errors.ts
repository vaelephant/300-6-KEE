export class OpsError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function jsonError(error: unknown, requestId: string): Response {
  if (error instanceof OpsError) {
    return Response.json(
      { error: { code: error.code, message: error.message }, requestId },
      { status: error.status, headers: privateHeaders() },
    );
  }
  return Response.json(
    { error: { code: "INTERNAL", message: "服务暂时不可用，请重试" }, requestId },
    { status: 500, headers: privateHeaders() },
  );
}

export function privateHeaders(): HeadersInit {
  return {
    "Cache-Control": "private, no-store",
    Pragma: "no-cache",
  };
}
