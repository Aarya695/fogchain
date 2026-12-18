import { defineConfig } from "@playwright/test";
const api = process.env.FOGCHAIN_TEST_API || "http://127.0.0.1:3000";
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(api))
  throw Error("Browser tests require a loopback SAM instance.");
export default defineConfig({
  testDir: "./browser",
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: "http://localhost:5173",
    channel: "chrome",
    viewport: { width: 1440, height: 1000 },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run build && npm run preview -- --port 5173 --strictPort",
    env: { VITE_FOGCHAIN_API_BASE_URL: api },
    url: "http://127.0.0.1:5173",
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
