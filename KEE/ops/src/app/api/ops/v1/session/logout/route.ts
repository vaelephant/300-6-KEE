import { cookies } from "next/headers";
import { assertOrigin, clearSessionCookie, requireOpsAdmin } from "@/server/auth";
import { jsonError, privateHeaders } from "@/server/errors";
import { keeLogout } from "@/server/kee";
import { destroySession, SESSION_COOKIE } from "@/server/session-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  try {
    assertOrigin(request);
    const admin = await requireOpsAdmin(request);
    destroySession(admin.session.id);
    await keeLogout(admin.session.upstreamToken);
    return Response.json(
      { data: { ok: true }, meta: { requestId } },
      { headers: { ...privateHeaders(), "Set-Cookie": clearSessionCookie() } },
    );
  } catch (error) {
    destroySession((await cookies()).get(SESSION_COOKIE)?.value);
    const response = jsonError(error, requestId);
    response.headers.set("Set-Cookie", clearSessionCookie());
    return response;
  }
}
