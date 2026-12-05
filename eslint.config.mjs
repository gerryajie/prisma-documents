import next from 'eslint-config-next';

const config = [
  ...next,
  { ignores: ['.next/**', 'node_modules/**', 'src/db/migrations/**', 'next-env.d.ts'] },
  {
    rules: {
      // ADR-0002 §2: tenant tables are only accessed through repositories in src/modules/**/repository.ts.
      'no-restricted-imports': ['error', {
        paths: [{ name: '@/db/client', importNames: ['getDb'], message: 'Use a tenant-scoped repository (ADR-0002 §2).' }],
      }],
    },
  },
  {
    files: ['src/modules/**/repository.ts', 'src/modules/auth/**', 'src/db/**', 'scripts/**', 'tests/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
];

export default config;
