import "server-only";
import { opsEnv } from "./env";
import { OpsError } from "./errors";

type KeeUser = {
  id: string;
  email: string;
  display_name: string;
  is_admin: boolean;
};

async function keeFetch(path: string, init: RequestInit): Promise<Response> {
  const env = opsEnv();
  const url = `${env.keeApiBaseUrl}${path}`;
  if (!url.startsWith(env.keeApiBaseUrl)) {
    throw new OpsError(400, "BAD_UPSTREAM", "非法上游地址");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    return await fetch(url, { ...init, redirect: "manual", signal: controller.signal, cache: "no-store" });
  } catch {
    throw new OpsError(503, "AUTH_UNAVAILABLE", "认证服务不可用，请重试");
  } finally {
    clearTimeout(timer);
  }
}

export async function keeLogin(email: string, password: string): Promise<{ user: KeeUser; token: string }> {
  const response = await keeFetch("/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (response.status >= 300 && response.status < 400) {
    throw new OpsError(502, "UPSTREAM_REDIRECT", "上游返回了重定向，已拒绝");
  }
  if (response.status === 429) throw new OpsError(429, "RATE_LIMITED", "登录过于频繁，请稍后重试");
  const body = (await response.json().catch(() => ({}))) as {
    user?: KeeUser;
    token?: string;
    error?: { code?: string; message?: string };
    code?: string;
    message?: string;
  };
  const code = body.error?.code ?? body.code;
  if (code === "password_login_disabled") {
    throw new OpsError(403, "PASSWORD_LOGIN_DISABLED", "当前部署已关闭密码登录，需另接已有 OIDC");
  }
  if (!response.ok || !body.user || !body.token) {
    throw new OpsError(401, "LOGIN_FAILED", "邮箱或密码不正确");
  }
  return { user: body.user, token: body.token };
}

export async function keeMe(token: string): Promise<KeeUser> {
  const response = await keeFetch("/auth/me", {
    headers: { authorization: `Bearer ${token}` },
  });
  if (response.status === 401 || response.status === 403) {
    throw new OpsError(401, "SESSION_EXPIRED", "会话已失效，请重新登录");
  }
  if (response.status === 429) throw new OpsError(429, "RATE_LIMITED", "认证服务繁忙，请重试");
  if (!response.ok) throw new OpsError(503, "AUTH_UNAVAILABLE", "认证服务不可用，请重试");
  return (await response.json()) as KeeUser;
}

export async function keeLogout(token: string) {
  try {
    await keeFetch("/auth/logout", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
  } catch {
    // 本地会话仍销毁
  }
}
