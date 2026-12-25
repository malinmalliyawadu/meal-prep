import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  // Each worker has its own database, so files run side by side.
  test: { include: ['tests/**/*.test.ts'], setupFiles: ['tests/setup.ts'], maxWorkers: 4, testTimeout: 15_000, hookTimeout: 30_000 },
});
