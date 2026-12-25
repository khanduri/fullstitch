import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'test',
  timeout: 120_000,
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? 'github' : 'list',
  projects: [
    { name: 'static', testMatch: 'privacy.spec.js' },
    { name: 'scale-1', testMatch: 'capture.spec.js', use: { scaleFactor: 1 } },
    { name: 'scale-2', testMatch: 'capture.spec.js', use: { scaleFactor: 2 } },
  ],
});
