import { defineConfig, devices } from "@playwright/test";

/**
 * E2E smoke tests. All GitHub / LLM traffic is mocked in the tests, but the server still needs env vars
 * that pass validation, so dummy values are supplied below.
 *
 * Browser: locally we drive the installed Microsoft Edge (`channel: "msedge"`, no download).
 * In CI (process.env.CI) we use the Playwright-installed Chromium (`npx playwright install --with-deps chromium`).
 *
 * Server: by default `next start -p 3333` against an existing production build (run `npm run build` first,
 * with the dummy env vars from this file). Set E2E_DEV=1 to use `next dev` instead (slower, no build needed).
 */
const PORT = Number(process.env.E2E_PORT ?? 3333);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const useDev = process.env.E2E_DEV === "1";

const dummyEnv = {
  NEXTAUTH_URL: BASE_URL,
  NEXTAUTH_SECRET: "e2e-dummy-secret-0123456789abcdef",
  GITHUB_CLIENT_ID: "e2e-dummy",
  GITHUB_CLIENT_SECRET: "e2e-dummy",
  DATABASE_URL: "postgresql://user:pass@localhost:5432/e2e?schema=public",
  NEXT_PUBLIC_SITE_URL: BASE_URL,
};

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: process.env.CI ? "chromium" : "edge",
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env.CI ? {} : { channel: "msedge" }),
      },
    },
  ],
  webServer: {
    command: useDev ? `npx next dev -p ${PORT}` : `npx next start -p ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { ...dummyEnv, NODE_ENV: useDev ? "development" : "production" },
  },
});
