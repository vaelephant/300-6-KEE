import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  use: {
    baseURL: process.env.KEE_OPS_ORIGIN ?? "http://127.0.0.1:8317",
  },
  webServer: process.env.KEE_OPS_E2E_SERVER
    ? undefined
    : {
        command: "pnpm start",
        url: "http://127.0.0.1:8317/login",
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
