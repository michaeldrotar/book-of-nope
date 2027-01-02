import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  use: {
    baseURL: 'http://127.0.0.1:4173', viewport: { width: 1360, height: 900 }, headless: true,
    // Live sites can't be reached from a test, because every visit counts against the limit that all the games share.
    launchOptions: { args: ['--mute-audio', '--host-resolver-rules=MAP *.stayputgames.com ~NOTFOUND, MAP *.playmarginoferror.com ~NOTFOUND'] },
  },
  webServer: { command: 'npm run dev -- --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: true },
});
