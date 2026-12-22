import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: { target: 'es2023', sourcemap: false },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'], maxWorkers: 2 },
});
