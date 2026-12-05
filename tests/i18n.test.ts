import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/messages/en';
import zh from '@/i18n/messages/zh';
import { createTranslator, fill } from '@/i18n/translate';

/** Every Indonesian source string passed to t(), msg() or pageTitle() in src/ (CRM-D-020). */
export function sourceKeys(dir = join(__dirname, '..', 'src')): Set<string> {
  const keys = new Set<string>();
  const re = /\b(?:t|msg|pageTitle)\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")/g;
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { if (name !== 'messages') walk(p); continue; }
      if (!/\.tsx?$/.test(name)) continue;
      for (const m of readFileSync(p, 'utf8').matchAll(re)) keys.add((m[1] ?? m[2]!).replace(/\\(.)/g, '$1'));
    }
  };
  walk(dir);
  return keys;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('i18n (CRM-D-020)', () => {
  const keys = sourceKeys();

  it.each([['en', en], ['zh', zh]] as const)('%s translates every source string with the same placeholders', (_, dict) => {
    const missing = [...keys].filter((k) => !(k in dict));
    expect(missing).toEqual([]);
    const badVars = [...keys].filter((k) => JSON.stringify(placeholders(k)) !== JSON.stringify(placeholders(dict[k]!)));
    expect(badVars).toEqual([]);
  });

  it.each([['en', en], ['zh', zh]] as const)('%s has no stale entries', (_, dict) => {
    expect(Object.keys(dict).filter((k) => !keys.has(k))).toEqual([]);
  });

  it('falls back to the source text, fills placeholders and formats per locale', () => {
    const t = createTranslator('en', { 'Halo, {name}': 'Hello, {name}' });
    expect(t('Halo, {name}', { name: 'Dewi' })).toBe('Hello, Dewi');
    expect(t('Tidak ada')).toBe('Tidak ada');
    expect(fill('{a}/{b}', { a: 1 })).toBe('1/{b}');
    expect(fill('{n} {n|deal|deals}', { n: 1 })).toBe('1 deal');
    expect(fill('{n} {n|deal|deals}', { n: 3 })).toBe('3 deals');
    expect(createTranslator('id', {}).idr(1_500_000)).toMatch(/^Rp\s?1\.500\.000$/);
    expect(t.idr(1_500_000)).toMatch(/^Rp\s?1,500,000$/);
    expect(createTranslator('zh', {}).date('2026-11-28T05:00:00Z')).toBe('2026年11月28日');
  });
});
