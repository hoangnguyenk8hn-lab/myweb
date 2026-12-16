import { defineConfig } from "@playwright/test";

const ci = !!process.env.CI && process.env.CI !== "false";
const baseURL =
  process.env.DIAGRAM_TEST_URL ||
  (ci ? "http://127.0.0.1:8787" : "http://localhost:5173");

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.mjs",
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  timeout: ci ? 60_000 : 120_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL,
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
    launchOptions: { executablePath: process.env.DIAGRAM_CHROMIUM },
  },
  webServer: process.env.DIAGRAM_TEST_URL
    ? undefined
    : {
        command: ci ? "npm run start -- --port 8787" : "npm run dev",
        url: baseURL,
        reuseExistingServer: !ci,
        timeout: 120_000,
        env: {
          WRANGLER_SEND_METRICS: "false",
          CLOUDFLARE_CF_FETCH_ENABLED: "false",
        },
      },
});
