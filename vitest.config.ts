import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: {
    '@': fileURLToPath(new URL('./src', import.meta.url)),
    // `server-only` throws outside a React server environment; tests run in plain Node.
    'server-only': fileURLToPath(new URL('./tests/support/server-only.ts', import.meta.url)),
  } },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Database-backed suites share one local *_test database; run files serially.
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
