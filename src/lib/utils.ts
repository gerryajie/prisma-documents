import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

const idr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const idrCompact = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', notation: 'compact', maximumFractionDigits: 1 });
const dateFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });

/** CRM-NFR-006: IDR currency, Asia/Jakarta time zone. */
export const formatIDR = (value: number, compact = false): string => (compact ? idrCompact : idr).format(value);
export const formatDate = (value: Date | string | null | undefined): string => (value ? dateFmt.format(new Date(value)) : '—');
