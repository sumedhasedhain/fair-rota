import { defineConfig } from 'vitest/config';

// Names and rotas stay in the browser, and this makes the browser enforce it: the page may load
// its own files and may not connect to anything.
const POLICY =
  "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'";

export default defineConfig({
  base: './',
  build: { target: 'es2023', modulePreload: false },
  worker: { format: 'es' },
  plugins: [
    {
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: () => [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY },
          injectTo: 'head-prepend',
        },
      ],
    },
  ],
  test: { include: ['tests/**/*.test.ts'], maxWorkers: 2, testTimeout: 60_000 },
});
