import js from '@eslint/js';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['dist', 'node_modules', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  ...ts.configs.strict,
  {
    rules: {
      // Array indexes in the solver are bounded by construction; `!` keeps that code readable.
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
);
