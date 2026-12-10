import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const PORT = 8080;
const isCI = Boolean(process.env.CI);

/**
 * 冒煙測試會真的開機 WebContainer：需要連到 StackBlitz 的 CDN 與 npm registry，
 * 單一測試可能花上一分鐘，因此放寬逾時，並且只跑 Chromium（WebContainer 唯一完整支援的瀏覽器）。
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: '../artifacts/test-results',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: [['list'], ['html', { outputFolder: '../artifacts/report', open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  /**
   * 對 dev server 跑而不是 build：`vite build` 會自動打開 visualizer 報表，
   * 而正式環境的 headers 來自 vercel.json，本機的 build + preview 本來就驗不到。
   */
  webServer: {
    command: `pnpm dev --strictPort --port ${PORT}`,
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
});
