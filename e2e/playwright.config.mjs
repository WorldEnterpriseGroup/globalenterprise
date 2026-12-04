import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.mjs$/,
  timeout: 120_000,
  retries: 0,
  // One worker: the handler's per-IP limit is part of what is under test.
  workers: 1,
  reporter: [["list"], ["junit", { outputFile: "results/junit.xml" }]],
  use: {
    ...devices["Desktop Chrome"],
    trace: "retain-on-failure",
  },
});
