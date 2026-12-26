"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { FilterBar } from "./FilterBar";
import { applyTheme } from "./theme";

const NAV = [
  ["总览", "/overview"],
  ["租户", "/tenants"],
  ["知识资产", "/assets"],
  ["使用分析", "/usage"],
  ["套餐配额", "/resources"],
  ["增强检索", "/context"],
  ["系统", "/system"],
] as const;

function ShellInner({
  displayName,
  children,
}: {
  displayName: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const query = params.toString();

  useEffect(() => {
    const stored = (localStorage.getItem("kee-ops-theme") as "light" | "dark" | "system") || "system";
    applyTheme(stored);
    const select = document.getElementById("kee-ops-theme") as HTMLSelectElement | null;
    if (select) select.value = stored;
  }, []);

  async function logout() {
    await fetch("/api/ops/v1/session/logout", { method: "POST", credentials: "include" });
    router.push("/login");
  }

  return (
    <div className="min-h-screen md:grid md:grid-cols-[220px_1fr]">
      <aside className="border-r border-[var(--line)] bg-[var(--surface)] p-4">
        <div className="mb-6 text-base font-medium">KEE 运营中心</div>
        <nav className="flex flex-col gap-1 text-sm">
          {NAV.map(([label, href]) => (
            <Link
              key={href}
              href={query ? `${href}?${query}` : href}
              className={`rounded-md px-2 py-1.5 ${pathname.startsWith(href) ? "bg-[var(--surface-2)]" : ""}`}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="mt-8 space-y-2 text-sm text-[var(--ink-2)]">
          <div>{displayName}</div>
          <select
            id="kee-ops-theme"
            defaultValue="system"
            aria-label="主题"
            className="w-full rounded-md border border-[var(--line)] bg-transparent px-2 py-1"
            onChange={(event) => {
              applyTheme(event.target.value as "light" | "dark" | "system");
            }}
          >
            <option value="system">跟随系统</option>
            <option value="light">浅色</option>
            <option value="dark">深色</option>
          </select>
          <button className="text-left" onClick={logout}>
            退出
          </button>
        </div>
      </aside>
      <div>
        <FilterBar />
        <main className="p-6">{children}</main>
      </div>
    </div>
  );
}

export function ConsoleShell({
  displayName,
  children,
}: {
  displayName: string;
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<div className="p-6">加载中</div>}>
      <ShellInner displayName={displayName}>{children}</ShellInner>
    </Suspense>
  );
}
