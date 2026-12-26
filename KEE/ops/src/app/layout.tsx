import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KEE SaaS 运营管理中心",
  description: "平台超级管理员只读运营台",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
