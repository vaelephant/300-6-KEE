import "server-only";
import { cookies, headers } from "next/headers";
import { opsEnv } from "./env";
import { OpsError } from "./errors";
import { keeMe } from "./kee";
import { destroySession, readSession, SESSION_COOKIE, type OpsSession } from "./session-store";

export type OpsAdmin = {
  requestId: string;
  session: OpsSession;
  userId: string;
  displayName: string;
};

const meCache = new WeakMap<Request, Promise<OpsAdmin>>();

function requestIdOf(request?: Request): string {
  return request?.headers.get("x-request-id") || crypto.randomUUID();
}

function cookieFromHeader(header: string | null): string | undefined {
  if (!header) return undefined;
  const parts = header.split(";").map((item) => item.trim());
  const found = parts.find((item) => item.startsWith(`${SESSION_COOKIE}=`));
  return found?.slice(SESSION_COOKIE.length + 1);
}

export function assertOrigin(request: Request) {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  const expected = opsEnv().origin;
  if (!origin || origin !== expected) {
    throw new OpsError(403, "CSRF", "请求来源校验失败");
  }
}

export async function requireOpsAdmin(request?: Request): Promise<OpsAdmin> {
  if (request && meCache.has(request)) return meCache.get(request)!;
  const run = (async () => {
    const requestId = requestIdOf(request);
    const sid = request
      ? cookieFromHeader(request.headers.get("cookie"))
      : ((await cookies()).get(SESSION_COOKIE)?.value ?? cookieFromHeader((await headers()).get("cookie")));
    const session = readSession(sid);
    if (!session) throw new OpsError(401, "UNAUTHENTICATED", "请先登录");
    let me;
    try {
      me = await keeMe(session.upstreamToken);
    } catch (error) {
      if (error instanceof OpsError && (error.status === 401 || error.status === 403)) {
        destroySession(session.id);
      }
      throw error;
    }
    if (!me.is_admin) {
      destroySession(session.id);
      throw new OpsError(403, "FORBIDDEN", "仅平台超级管理员可访问运营中心");
    }
    const allow = opsEnv().adminIds;
    if (allow.length > 0 && !allow.includes(me.id)) {
      destroySession(session.id);
      throw new OpsError(403, "FORBIDDEN", "当前管理员不在运营白名单中");
    }
    return {
      requestId,
      session,
      userId: me.id,
      displayName: me.display_name,
    };
  })();
  if (request) meCache.set(request, run);
  return run;
}

export function sessionCookie(id: string, maxAgeSec: number): string {
  const env = opsEnv();
  const parts = [
    `${SESSION_COOKIE}=${id}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
  ];
  if (env.cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
