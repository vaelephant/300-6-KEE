import { expect, test } from "@playwright/test";

test("login page is branded and overview API rejects anonymous access", async ({ page, request }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "KEE SaaS 运营管理中心" })).toBeVisible();
  const response = await request.get("/api/ops/v1/overview");
  expect(response.status()).toBe(401);
  const body = await response.json();
  expect(body.data).toBeUndefined();
  expect(body.error.code).toBe("UNAUTHENTICATED");
});

test("overview page redirects anonymous visitors to login", async ({ page }) => {
  await page.goto("/overview");
  await expect(page).toHaveURL(/\/login/);
});

test("admin can log in and open overview when credentials are provided", async ({ page }) => {
  const email = process.env.KEE_OPS_E2E_EMAIL;
  const password = process.env.KEE_OPS_E2E_PASSWORD;
  test.skip(!email || !password, "KEE API admin credentials are required for login e2e");
  await page.goto("/login");
  await page.getByPlaceholder("邮箱").fill(email!);
  await page.getByPlaceholder("密码").fill(password!);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page.getByRole("heading", { name: "总览" })).toBeVisible();
  await expect(page.getByText("当前租户")).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "租户", exact: true }).click();
  await expect(page.getByRole("heading", { name: "租户" })).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "知识资产", exact: true }).click();
  await expect(page.getByRole("heading", { name: "知识资产" })).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "使用分析", exact: true }).click();
  await expect(page.getByRole("heading", { name: "使用分析" })).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "套餐配额", exact: true }).click();
  await expect(page.getByRole("heading", { name: "套餐与配额" })).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "增强检索", exact: true }).click();
  await expect(page.getByRole("heading", { name: "增强检索加工" })).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "系统", exact: true }).click();
  await expect(page.getByRole("heading", { name: "系统状态" })).toBeVisible();
});
