import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  workers: 1,
  use: { browserName: "chromium", baseURL: process.env.TEST_BASE_URL },
  projects: [
    { name: "手机", use: { viewport: { width: 375, height: 812 }, hasTouch: true } },
    { name: "桌面", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
