"use client";

import { FormEvent, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const reason = params.get("reason");
  const [error, setError] = useState(
    reason === "expired"
      ? "会话已过期，请重新登录"
      : reason === "forbidden"
        ? "当前账号无权访问运营中心"
        : reason === "unavailable"
          ? "认证服务不可用，请重试"
          : "",
  );

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/ops/v1/session/login", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(body.error?.message ?? "登录失败");
      return;
    }
    router.push("/overview");
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <h1 className="text-2xl font-medium">KEE SaaS 运营管理中心</h1>
      <p className="mt-2 text-sm text-[var(--ink-2)]">仅平台超级管理员可登录。业务写操作仍在原后台完成。</p>
      <form className="mt-6 space-y-3" onSubmit={onSubmit}>
        <input
          className="w-full rounded-md border border-[var(--line)] bg-[var(--surface)] px-3 py-2"
          placeholder="邮箱"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <input
          type="password"
          className="w-full rounded-md border border-[var(--line)] bg-[var(--surface)] px-3 py-2"
          placeholder="密码"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {error ? <div className="text-sm text-[var(--danger)]">{error}</div> : null}
        <button className="w-full rounded-md bg-[var(--ink)] px-3 py-2 text-[var(--surface)]">登录</button>
      </form>
    </main>
  );
}
