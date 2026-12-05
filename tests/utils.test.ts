import { describe, expect, it } from 'vitest';
import { cn, formatDate, formatIDR } from '@/lib/utils';

describe('utils', () => {
  it('formats IDR without decimals (CRM-NFR-006)', () => {
    expect(formatIDR(12_500_000).replace(/\s/g, ' ')).toBe('Rp 12.500.000');
  });

  it('formats dates in Asia/Jakarta and tolerates empty values', () => {
    expect(formatDate('2026-11-28T20:00:00Z')).toContain('29'); // 03:00 WIB next day
    expect(formatDate(null)).toBe('—');
  });

  it('merges tailwind classes', () => {
    expect(cn('px-2', 'px-4', false && 'hidden')).toBe('px-4');
  });
});
