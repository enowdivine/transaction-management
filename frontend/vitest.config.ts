import { defineConfig } from 'vitest/config';

/**
 * Deliberately separate from vite.config.ts, and deliberately the same shape as
 * the backend's: one testing story across the repo.
 *
 * No `environment: 'jsdom'` and no React Testing Library. Everything under test
 * here is a pure function, and the DOM-dependent parts of the app are thin
 * wrappers over them. Adding a browser environment for tests that do not need
 * one buys nothing but a slower suite and a larger dependency tree.
 */
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
});
