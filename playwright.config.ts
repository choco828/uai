import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/globalSetup.ts",
  workers: 1,
  fullyParallel: false,
  use: {
    headless: true,
    baseURL: process.env.UAI_E2E_URL,
    viewport: { width: 1600, height: 900 }
  }
});
