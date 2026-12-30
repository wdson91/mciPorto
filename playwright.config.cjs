const { defineConfig, devices } = require('@playwright/test');
module.exports = defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 90000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  webServer: [
    { command: 'pnpm dev:api', url: 'http://localhost:4000/health/ready', reuseExistingServer: !process.env.CI },
    { command: 'node infra/serve-static.cjs', url: 'http://localhost:3000', reuseExistingServer: !process.env.CI },
  ],
});
