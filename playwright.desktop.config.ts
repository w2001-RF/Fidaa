import { defineConfig } from '@playwright/test';

/** The desktop version, run from the build in dist/ (npm run test:desktop). */
export default defineConfig({ testDir: './tests-desktop', workers: 1, timeout: 120_000, reporter: 'list' });
