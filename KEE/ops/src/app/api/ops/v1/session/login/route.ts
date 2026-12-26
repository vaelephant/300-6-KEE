import { audit } from "@/server/audit";
import { assertOrigin, sessionCookie } from "@/server/auth";
import { jsonError, OpsError, privateHeaders } from "@/server/errors";
import { keeLogin, keeMe } from "@/server/kee";
import { rateLimit } from "@/server/rate-limit";
import { createSession } from "@/server/session-store";
import { opsEnv } from "@/server/env";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const started = Date.now();
  const requestId = crypto.randomUUID();
  try {
    assertOrigin(request);
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!rateLimit(`login:${ip}`, 10, 60_000)) throw new OpsError(429, "RATE_LIMITED", "登录过于频繁");
    const text = await request.text();
    if (text.length > 4096) throw new OpsError(413, "BODY_TOO_LARGE", "请求体过大");
    const body = JSON.parse(text) as { email?: string; password?: string };
    if (!body.email || !body.password) throw new OpsError(400, "BAD_REQUEST", "需要邮箱和密码");
    const login = await keeLogin(body.email, body.password);
    const me = await keeMe(login.token);
    if (!me.is_admin) throw new OpsError(403, "FORBIDDEN", "仅平台超级管理员可登录运营中心");
    const allow = opsEnv().adminIds;
    if (allow.length > 0 && !allow.includes(me.id)) {
      throw new OpsError(403, "FORBIDDEN", "当前管理员不在运营白名单中");
    }
    const session = createSession({
      userId: me.id,
      displayName: me.display_name,
      email: me.email,
      upstreamToken: login.token,
    });
    audit({ requestId, actorId: me.id, action: "session.login", status: 200, elapsedMs: Date.now() - started });
    return Response.json(
      {
        data: { userId: me.id, displayName: me.display_name, expiresInSec: opsEnv().sessionIdleMinutes * 60 },
        meta: { requestId },
      },
      { headers: { ...privateHeaders(), "Set-Cookie": sessionCookie(session.id, opsEnv().sessionIdleMinutes * 60) } },
    );
  } catch (error) {
    const response = jsonError(error, requestId);
    audit({ requestId, action: "session.login", status: response.status, elapsedMs: Date.now() - started });
    return response;
  }
}
