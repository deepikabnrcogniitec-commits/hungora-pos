const { defineConfig } = require('@playwright/test');

// The tests use the production build and their own databases, never the one in backend/.env.
module.exports = defineConfig({
  testDir: 'e2e',
  timeout: 40_000,
  expect: { timeout: 6_000 },
  workers: 4,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:5100', trace: 'retain-on-failure', screenshot: 'only-on-failure', timezoneId: 'Asia/Kolkata', locale: 'en-IN', viewport: { width: 1366, height: 820 }, actionTimeout: 6_000,
    launchOptions: { executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] },
  },
  webServer: [
    { command: 'node e2e/server.js 5100 hsmartserve_e2e seed', url: 'http://localhost:5100/api/health', timeout: 40_000 },
    { command: 'node e2e/server.js 5101 hsmartserve_e2e_setup', url: 'http://localhost:5101/api/health', timeout: 40_000 },
    { command: 'node e2e/server.js 5102 hsmartserve_e2e_sample', url: 'http://localhost:5102/api/health', timeout: 40_000 },
  ],
});
