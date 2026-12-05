import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Loads `.env.local` for local scripts without overriding variables already set (e.g. by Vercel). */
export function loadLocalEnv(): void {
  const file = resolve(process.cwd(), '.env.local');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trimStart().startsWith('#')) continue;
    const [, key, value] = m as unknown as [string, string, string];
    if (process.env[key] === undefined) process.env[key] = value.replace(/^["']|["']$/g, '');
  }
}

/** Tests may only ever touch a LOCAL database whose name ends with `_test`. */
export function assertLocalTestDatabase(url: string): void {
  const u = new URL(url);
  const local = ['localhost', '127.0.0.1', '::1', ''].includes(u.hostname);
  const name = u.pathname.replace(/^\//, '');
  if (!local || !name.endsWith('_test')) {
    throw new Error('Refusing to use TEST_DATABASE_URL: it must be a local database whose name ends with "_test".');
  }
}
