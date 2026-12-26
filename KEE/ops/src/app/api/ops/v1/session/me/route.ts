import { requireOpsAdmin } from "@/server/auth";
import { jsonError, privateHeaders } from "@/server/errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = crypto.randomUUID();
  try {
    const admin = await requireOpsAdmin(request);
    return Response.json(
      { data: { userId: admin.userId, displayName: admin.displayName }, meta: { requestId } },
      { headers: privateHeaders() },
    );
  } catch (error) {
    return jsonError(error, requestId);
  }
}
