import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const deepImport = {
  group: ['@clinickel/*/src/*', '**/packages/*/src/*'],
  message: 'Import a package through its public entry point.',
};

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/.turbo/**',
      '.autopilot/**',
      'test-results/**',
      'playwright-report/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.strict,
  {
    languageOptions: { globals: globals.node },
    rules: { 'no-restricted-imports': ['error', { patterns: [deepImport] }] },
  },
  {
    // Business rules stay free of frameworks, storage and outside services.
    files: ['packages/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            deepImport,
            {
              group: [
                '@clinickel/db*',
                '@clinickel/adapters*',
                '@clinickel/ui*',
                'hono*',
                'react*',
                'drizzle-orm*',
              ],
              message: 'core must not depend on frameworks, storage or adapters.',
            },
          ],
        },
      ],
    },
  },
);
