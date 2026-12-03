import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45000,
  expect: {
    timeout: 10000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: [
    ['list'],
    ['json', { outputFile: '.playwright-cli/test-results.json' }],
  ],
  use: {
    baseURL: 'http://localhost:3000',
    screenshot: 'off',
    launchOptions: {
      executablePath: '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
      ],
    },
  },
});
