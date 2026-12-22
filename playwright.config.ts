import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  outputDir: ".local/e2e",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: process.env.SWOS_TEST_URL || "http://127.0.0.1:4170",
    channel: process.env.CHROME_CHANNEL || "chrome",
    viewport: { width: 1440, height: 960 },
  },
});
