import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    headless: true,
    trace: "on-first-retry",
  },
  webServer: [
    {
      command: "node apps/server/dist/index.js",
      url: "http://localhost:4000/api/health",
      timeout: 30_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "node node_modules/next/dist/bin/next start apps/web -p 3000",
      url: "http://localhost:3000/login",
      timeout: 30_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
