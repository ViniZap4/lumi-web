import { defineConfig } from 'vitest/config';

// Standalone: no Svelte, no DOM (environment node).
export default defineConfig({
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
