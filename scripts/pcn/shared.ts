/**
 * PCN demo world (PRS-STR-005), IDENTICAL in all six Prisma apps (scripts/pcn/shared.ts). One FICTIONAL IT & security
 * integrator, "PT Prisma Centra Nusantara": it sells and installs servers, networks, CCTV and access control. The whole
 * business story is simulated once, deterministically, so every app seeds the same people, customers, deals, projects,
 * purchase requests, orders, receipts, stock documents and documents, with the same ids and numbers:
 *   CRM deal won -> goods issue in Inventory + installation project in Projects -> material needs -> purchase request,
 *   quotations and PO in Procurement -> goods receipt -> stock receipt in Inventory; HR holds the people, Documents the
 *   contracts, SOPs and policies linked from CRM, Procurement and HR.
 * Ids are derived from stable keys (not random) and dates are relative to the seeding day (Asia/Jakarta), so seeding
 * the six apps separately on the same day lines everything up. Names, companies and emails (reserved `.example`
 * domains, 555 numbers) are invented; the owner's real login is never committed (DEMO_OWNER_EMAIL / DEMO_OWNER_NAME).
 * No database access and no app imports here.
 */
import { createHash } from 'node:crypto';

export const PCN_TENANT_NAME = 'PT Prisma Centra Nusantara';
export const PCN_DOMAIN = 'pcn.example';
export const PCN_DATASET = 'pcn';

const DAY = 86_400_000, HOUR = 3_600_000, MIN = 60_000, WIB = 7 * HOUR;
export const TIME = { DAY, HOUR, MIN, WIB } as const;

/** A stable UUID (version-4 layout) for a key: the same key gives the same id in every app. */
export function pcnId(key: string): string {
  const h = createHash('sha256').update(`pcn-demo:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16]!, 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** mulberry32: small seeded PRNG. */
export function prng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!;
  const shuffle = <T>(xs: readonly T[]): T[] => { const b = [...xs]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [b[i], b[j]] = [b[j]!, b[i]!]; } return b; };
  const weighted = <T>(xs: readonly (readonly [T, number])[]): T => { let x = next() * xs.reduce((s, [, w]) => s + w, 0); for (const [v, w] of xs) { if ((x -= w) <= 0) return v; } return xs[xs.length - 1]![0]; };
  return { next, int, pick, shuffle, weighted };
}
export type Rng = ReturnType<typeof prng>;

export const wibDate = (t: number) => new Date(t + WIB).toISOString().slice(0, 10);
export const startOfDayWib = (t: number) => { const d = new Date(t + WIB); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - WIB; };
/** A working-hours instant (08:00–17:00 WIB) on the day of `t`, pushed off Sundays. */
export const workTime = (t: number, r: Rng) => {
  let d = startOfDayWib(t);
  if (new Date(d + WIB).getUTCDay() === 0) d += DAY;
  return d + (8 + r.int(0, 8)) * HOUR + r.int(0, 59) * MIN;
};

// ---- organisation ---------------------------------------------------------------------------------------------------
export type AppKey = 'crm' | 'inventory' | 'procurement' | 'projects' | 'hr' | 'documents';
export type Role = 'owner' | 'admin' | 'manager' | 'sales' | 'staff';
export type DeptKey = 'dir' | 'sdm' | 'keu' | 'jual' | 'prj' | 'pgd' | 'gdg';
export const DEPARTMENTS: readonly { key: DeptKey; name: string; code: string }[] = [
  { key: 'dir', name: 'Direksi', code: 'DIR' },
  { key: 'sdm', name: 'SDM & Umum', code: 'SDM' },
  { key: 'keu', name: 'Keuangan', code: 'KEU' },
  { key: 'jual', name: 'Penjualan', code: 'JUAL' },
  { key: 'prj', name: 'Proyek & Instalasi', code: 'PRJ' },
  { key: 'pgd', name: 'Pengadaan', code: 'PGD' },
  { key: 'gdg', name: 'Gudang & Logistik', code: 'GDG' },
];
export type LocKey = 'jkt' | 'sby' | 'bdg';
/** Offices with a warehouse; coordinates are approximate and fictional. */
export const LOCATIONS: readonly { key: LocKey; code: string; name: string; office: string; address: string; lat: number; lng: number; radiusM: number }[] = [
  { key: 'jkt', code: 'JKT', name: 'Gudang Pusat Jakarta', office: 'Kantor Pusat & Gudang Jakarta', address: 'Jl. Raya Cakung Cilincing No. 18, Jakarta Timur', lat: -6.16552, lng: 106.93694, radiusM: 150 },
  { key: 'sby', code: 'SBY', name: 'Gudang Surabaya', office: 'Kantor Cabang & Gudang Surabaya', address: 'Jl. Margomulyo Indah Blok C-7, Surabaya', lat: -7.23984, lng: 112.68013, radiusM: 200 },
  { key: 'bdg', code: 'BDG', name: 'Gudang Bandung', office: 'Kantor Cabang & Gudang Bandung', address: 'Jl. Gedebage Selatan No. 21, Bandung', lat: -6.94452, lng: 107.68903, radiusM: 200 },
];

export interface Person {
  key: string; name: string; gender: 'male' | 'female'; dept: DeptKey; position: string; manager: string | null;
  type: 'permanent' | 'contract' | 'probation' | 'intern'; join: string | number; end?: number; ptkp: string; base: number; allowance: number;
  shift?: boolean; loc?: LocKey; field?: boolean; late?: number; birthday?: number;
  exit?: { month: -1 | -2; day: number; reason: 'resigned' | 'contract_ended' };
  /** App logins and their role per app. */
  apps: Partial<Record<AppKey, Role>>;
  /** Projects: hourly cost (rupiah). */
  hourly?: number;
}
const ALL_OWNER: Person['apps'] = { crm: 'owner', inventory: 'owner', procurement: 'owner', projects: 'owner', hr: 'owner', documents: 'owner' };
const ALL_ADMIN: Person['apps'] = { crm: 'admin', inventory: 'admin', procurement: 'admin', projects: 'admin', hr: 'admin', documents: 'admin' };
/** `join`: a date, or days before today; `end`: contract end in days after today. 50 employees. */
export const PEOPLE: readonly Person[] = [
  // Direksi
  { key: 'owner', name: 'Direktur Utama PCN', gender: 'male', dept: 'dir', position: 'Direktur Utama', manager: null, type: 'permanent', join: '2012-04-02', ptkp: 'K/2', base: 45_000_000, allowance: 7_500_000, apps: ALL_OWNER },
  { key: 'ratna', name: 'Ratna Kusumawati', gender: 'female', dept: 'dir', position: 'Direktur Operasional', manager: 'owner', type: 'permanent', join: '2013-08-05', ptkp: 'K/1', base: 32_000_000, allowance: 5_000_000, apps: ALL_ADMIN },
  // SDM & Umum
  { key: 'sari', name: 'Sari Wulandari', gender: 'female', dept: 'sdm', position: 'Manajer SDM & Umum', manager: 'ratna', type: 'permanent', join: '2016-07-11', ptkp: 'K/1', base: 16_000_000, allowance: 2_000_000, apps: { hr: 'admin', documents: 'admin' } },
  { key: 'fitri', name: 'Fitri Handayani', gender: 'female', dept: 'sdm', position: 'Staf SDM', manager: 'sari', type: 'permanent', join: '2021-02-01', ptkp: 'TK/0', base: 6_800_000, allowance: 750_000, birthday: 18, apps: { hr: 'staff', documents: 'staff' } },
  { key: 'wahyu', name: 'Wahyu Pratama', gender: 'male', dept: 'sdm', position: 'Staf Umum', manager: 'sari', type: 'permanent', join: '2019-09-16', ptkp: 'K/1', base: 5_900_000, allowance: 500_000, apps: {} },
  { key: 'lina', name: 'Lina Marpaung', gender: 'female', dept: 'sdm', position: 'Resepsionis', manager: 'sari', type: 'contract', join: '2025-06-02', end: 180, ptkp: 'TK/0', base: 5_600_000, allowance: 400_000, apps: {} },
  { key: 'nadia', name: 'Nadia Putri', gender: 'female', dept: 'sdm', position: 'Magang', manager: 'fitri', type: 'intern', join: 95, end: 85, ptkp: 'TK/0', base: 3_000_000, allowance: 0, apps: {} },
  // Keuangan
  { key: 'yuliana', name: 'Yuliana Hartono', gender: 'female', dept: 'keu', position: 'Manajer Keuangan', manager: 'ratna', type: 'permanent', join: '2015-10-05', ptkp: 'K/2', base: 18_000_000, allowance: 2_000_000, apps: { hr: 'manager', documents: 'manager' } },
  { key: 'andi', name: 'Andi Saputra', gender: 'male', dept: 'keu', position: 'Akuntan', manager: 'yuliana', type: 'permanent', join: '2018-04-02', ptkp: 'K/1', base: 9_500_000, allowance: 1_000_000, apps: { documents: 'staff' } },
  { key: 'melati', name: 'Melati Kusumawati', gender: 'female', dept: 'keu', position: 'Staf Keuangan', manager: 'yuliana', type: 'permanent', join: '2022-01-10', ptkp: 'TK/0', base: 7_200_000, allowance: 750_000, birthday: 3, apps: {} },
  { key: 'rizky', name: 'Rizky Firmansyah', gender: 'male', dept: 'keu', position: 'Staf Pajak', manager: 'yuliana', type: 'probation', join: 70, end: 20, ptkp: 'TK/0', base: 7_000_000, allowance: 500_000, apps: {} },
  { key: 'kevin', name: 'Kevin Tanoto', gender: 'male', dept: 'keu', position: 'Staf Penagihan', manager: 'yuliana', type: 'permanent', join: '2021-06-07', ptkp: 'TK/1', base: 7_100_000, allowance: 600_000, exit: { month: -2, day: 17, reason: 'resigned' }, apps: {} },
  // Penjualan
  { key: 'bambang', name: 'Bambang Kurniawan', gender: 'male', dept: 'jual', position: 'Manajer Penjualan', manager: 'ratna', type: 'permanent', join: '2015-01-12', ptkp: 'K/3', base: 19_000_000, allowance: 3_000_000, field: true, apps: { crm: 'manager', hr: 'manager', documents: 'manager' } },
  { key: 'yoga', name: 'Yoga Pradana', gender: 'male', dept: 'jual', position: 'Account Manager', manager: 'bambang', type: 'permanent', join: '2020-08-03', ptkp: 'K/0', base: 9_500_000, allowance: 1_500_000, field: true, late: 0.12, apps: { crm: 'sales' } },
  { key: 'citra', name: 'Citra Ayuningtyas', gender: 'female', dept: 'jual', position: 'Account Manager', manager: 'bambang', type: 'permanent', join: '2021-03-15', ptkp: 'TK/0', base: 9_300_000, allowance: 1_500_000, field: true, apps: { crm: 'sales' } },
  { key: 'ferry', name: 'Ferry Gunawan', gender: 'male', dept: 'jual', position: 'Account Manager', manager: 'bambang', type: 'permanent', join: '2019-05-06', ptkp: 'K/2', base: 9_800_000, allowance: 1_500_000, field: true, late: 0.2, apps: { crm: 'sales' } },
  { key: 'intan', name: 'Intan Permata', gender: 'female', dept: 'jual', position: 'Account Manager', manager: 'bambang', type: 'permanent', join: '2023-02-13', ptkp: 'TK/0', base: 8_900_000, allowance: 1_500_000, field: true, birthday: 27, apps: { crm: 'sales' } },
  { key: 'dimas', name: 'Dimas Prakoso', gender: 'male', dept: 'jual', position: 'Account Manager', manager: 'bambang', type: 'contract', join: '2025-09-01', end: 270, ptkp: 'TK/0', base: 8_500_000, allowance: 1_000_000, field: true, apps: { crm: 'sales' } },
  { key: 'reza', name: 'Reza Mahendra', gender: 'male', dept: 'jual', position: 'Presales Engineer', manager: 'bambang', type: 'permanent', join: '2021-06-07', ptkp: 'TK/1', base: 11_000_000, allowance: 1_500_000, field: true, apps: { crm: 'sales' } },
  { key: 'ayu', name: 'Ayu Lestari', gender: 'female', dept: 'jual', position: 'Admin Penjualan', manager: 'bambang', type: 'permanent', join: '2020-01-20', ptkp: 'K/0', base: 6_200_000, allowance: 500_000, apps: { crm: 'sales' } },
  // Proyek & Instalasi
  { key: 'hendra', name: 'Hendra Wijaya', gender: 'male', dept: 'prj', position: 'Manajer Proyek & Instalasi', manager: 'ratna', type: 'permanent', join: '2014-06-05', ptkp: 'K/2', base: 20_000_000, allowance: 2_500_000, field: true, hourly: 175_000, apps: { projects: 'manager', procurement: 'staff', hr: 'manager', documents: 'manager' } },
  { key: 'dian', name: 'Dian Anggraini', gender: 'female', dept: 'prj', position: 'Project Manager', manager: 'hendra', type: 'permanent', join: '2017-11-13', ptkp: 'K/1', base: 15_000_000, allowance: 1_500_000, hourly: 150_000, apps: { projects: 'manager', procurement: 'staff' } },
  { key: 'arief', name: 'Arief Budiman', gender: 'male', dept: 'prj', position: 'Project Manager', manager: 'hendra', type: 'permanent', join: '2018-09-03', ptkp: 'K/2', base: 14_500_000, allowance: 1_500_000, field: true, hourly: 145_000, apps: { projects: 'manager', procurement: 'staff' } },
  { key: 'sekar', name: 'Sekar Ayu Pertiwi', gender: 'female', dept: 'prj', position: 'Project Manager', manager: 'hendra', type: 'permanent', join: '2020-02-17', ptkp: 'TK/0', base: 13_500_000, allowance: 1_500_000, hourly: 140_000, apps: { projects: 'manager' } },
  { key: 'agus', name: 'Agus Setiawan', gender: 'male', dept: 'prj', position: 'Network Engineer', manager: 'hendra', type: 'permanent', join: '2020-02-03', ptkp: 'K/1', base: 10_500_000, allowance: 1_200_000, field: true, hourly: 95_000, apps: { projects: 'staff', hr: 'staff' } },
  { key: 'joko', name: 'Joko Santoso', gender: 'male', dept: 'prj', position: 'Teknisi CCTV', manager: 'hendra', type: 'permanent', join: '2021-09-06', ptkp: 'K/0', base: 7_400_000, allowance: 1_200_000, field: true, late: 0.15, hourly: 75_000, apps: { projects: 'staff' } },
  { key: 'galih', name: 'Galih Saputro', gender: 'male', dept: 'prj', position: 'System Engineer', manager: 'hendra', type: 'permanent', join: '2022-07-18', ptkp: 'TK/0', base: 10_000_000, allowance: 1_200_000, field: true, hourly: 90_000, apps: { projects: 'staff' } },
  { key: 'bayu', name: 'Bayu Nugroho', gender: 'male', dept: 'prj', position: 'Teknisi Jaringan', manager: 'hendra', type: 'permanent', join: '2023-04-10', ptkp: 'TK/0', base: 6_900_000, allowance: 1_200_000, field: true, hourly: 70_000, apps: { projects: 'staff' } },
  { key: 'irfan', name: 'Irfan Maulana', gender: 'male', dept: 'prj', position: 'Teknisi CCTV', manager: 'hendra', type: 'contract', join: '2025-03-03', end: 50, ptkp: 'TK/0', base: 6_600_000, allowance: 1_000_000, field: true, hourly: 65_000, apps: { projects: 'staff' } },
  { key: 'rudi', name: 'Rudi Hermawan', gender: 'male', dept: 'prj', position: 'Teknisi Jaringan', manager: 'hendra', type: 'contract', join: 9, end: 356, ptkp: 'K/0', base: 6_500_000, allowance: 1_000_000, field: true, hourly: 65_000, apps: { projects: 'staff' } },
  { key: 'fikri', name: 'Fikri Ramadhan', gender: 'male', dept: 'prj', position: 'System Engineer', manager: 'hendra', type: 'permanent', join: '2019-10-14', ptkp: 'K/1', base: 10_800_000, allowance: 1_200_000, field: true, hourly: 95_000, apps: { projects: 'staff' } },
  { key: 'yusuf', name: 'Yusuf Hidayat', gender: 'male', dept: 'prj', position: 'Teknisi Elektrikal', manager: 'hendra', type: 'permanent', join: '2018-03-19', ptkp: 'K/3', base: 7_600_000, allowance: 1_200_000, field: true, hourly: 75_000, apps: { projects: 'staff' } },
  { key: 'oki', name: 'Oki Setiawan', gender: 'male', dept: 'prj', position: 'Teknisi Jaringan', manager: 'hendra', type: 'permanent', join: '2022-11-07', ptkp: 'TK/0', base: 6_800_000, allowance: 1_200_000, field: true, hourly: 70_000, apps: { projects: 'staff' } },
  { key: 'rendy', name: 'Rendy Saputra', gender: 'male', dept: 'prj', position: 'Teknisi CCTV', manager: 'hendra', type: 'permanent', join: '2021-01-11', ptkp: 'K/0', base: 6_700_000, allowance: 1_100_000, field: true, loc: 'sby', hourly: 70_000, apps: { projects: 'staff' } },
  { key: 'gilang', name: 'Gilang Pratama', gender: 'male', dept: 'prj', position: 'Teknisi Jaringan', manager: 'hendra', type: 'permanent', join: '2022-05-23', ptkp: 'TK/0', base: 6_700_000, allowance: 1_100_000, field: true, loc: 'bdg', hourly: 70_000, apps: { projects: 'staff' } },
  { key: 'hana', name: 'Hana Safitri', gender: 'female', dept: 'prj', position: 'Drafter & Dokumentasi Teknis', manager: 'hendra', type: 'permanent', join: '2023-01-09', ptkp: 'TK/0', base: 7_200_000, allowance: 800_000, hourly: 70_000, apps: { projects: 'staff', documents: 'staff' } },
  { key: 'wulan', name: 'Wulan Sari', gender: 'female', dept: 'prj', position: 'Koordinator Proyek', manager: 'hendra', type: 'permanent', join: '2019-11-11', ptkp: 'K/1', base: 9_000_000, allowance: 1_000_000, hourly: 85_000, apps: { projects: 'staff' } },
  { key: 'dodi', name: 'Dodi Kurnia', gender: 'male', dept: 'prj', position: 'Teknisi Jaringan', manager: 'hendra', type: 'contract', join: '2024-11-04', ptkp: 'TK/0', base: 6_400_000, allowance: 900_000, field: true, exit: { month: -1, day: 14, reason: 'contract_ended' }, apps: {} },
  // Pengadaan
  { key: 'yudi', name: 'Yudi Kurniawan', gender: 'male', dept: 'pgd', position: 'Manajer Pengadaan', manager: 'ratna', type: 'permanent', join: '2016-05-09', ptkp: 'K/2', base: 17_000_000, allowance: 2_000_000, apps: { procurement: 'manager', hr: 'manager', documents: 'manager' } },
  { key: 'maya', name: 'Maya Putri', gender: 'female', dept: 'pgd', position: 'Staf Pengadaan', manager: 'yudi', type: 'permanent', join: '2020-04-06', ptkp: 'TK/0', base: 7_800_000, allowance: 750_000, apps: { procurement: 'staff', hr: 'staff' } },
  { key: 'fajar', name: 'Fajar Nugroho', gender: 'male', dept: 'pgd', position: 'Staf Pengadaan', manager: 'yudi', type: 'permanent', join: '2019-08-19', ptkp: 'K/1', base: 8_000_000, allowance: 750_000, apps: { procurement: 'staff' } },
  { key: 'nanda', name: 'Nanda Pratiwi', gender: 'female', dept: 'pgd', position: 'Staf Pengadaan', manager: 'yudi', type: 'contract', join: '2025-02-03', end: 60, ptkp: 'TK/0', base: 7_000_000, allowance: 500_000, apps: { procurement: 'staff' } },
  { key: 'teddy', name: 'Teddy Halim', gender: 'male', dept: 'pgd', position: 'Analis Vendor', manager: 'yudi', type: 'permanent', join: '2022-08-15', ptkp: 'TK/0', base: 8_500_000, allowance: 750_000, apps: { procurement: 'staff' } },
  // Gudang & Logistik
  { key: 'lestari', name: 'Dewi Lestari', gender: 'female', dept: 'gdg', position: 'Kepala Gudang', manager: 'ratna', type: 'permanent', join: '2016-02-01', ptkp: 'K/1', base: 14_000_000, allowance: 1_500_000, shift: true, apps: { inventory: 'manager', procurement: 'staff', hr: 'manager', documents: 'manager' } },
  { key: 'budi', name: 'Budi Hartono', gender: 'male', dept: 'gdg', position: 'Staf Gudang', manager: 'lestari', type: 'permanent', join: '2018-07-02', ptkp: 'K/2', base: 6_100_000, allowance: 600_000, shift: true, late: 0.22, apps: { inventory: 'staff', hr: 'staff' } },
  { key: 'slamet', name: 'Slamet Riyadi', gender: 'male', dept: 'gdg', position: 'Staf Gudang', manager: 'lestari', type: 'permanent', join: '2017-03-13', ptkp: 'K/3', base: 6_200_000, allowance: 600_000, shift: true, apps: { inventory: 'staff' } },
  { key: 'hadi', name: 'Hadi Susilo', gender: 'male', dept: 'gdg', position: 'Staf Gudang', manager: 'lestari', type: 'permanent', join: '2020-10-12', ptkp: 'K/1', base: 5_800_000, allowance: 500_000, shift: true, loc: 'sby', apps: { inventory: 'staff' } },
  { key: 'asep', name: 'Asep Saepudin', gender: 'male', dept: 'gdg', position: 'Staf Gudang', manager: 'lestari', type: 'permanent', join: '2021-04-05', ptkp: 'K/1', base: 5_700_000, allowance: 500_000, shift: true, loc: 'bdg', birthday: 9, apps: { inventory: 'staff' } },
  { key: 'maria', name: 'Maria Ulfa', gender: 'female', dept: 'gdg', position: 'Admin Gudang', manager: 'lestari', type: 'permanent', join: '2020-04-06', ptkp: 'TK/0', base: 6_300_000, allowance: 500_000, shift: true, apps: { inventory: 'staff' } },
  { key: 'teguh', name: 'Teguh Wibowo', gender: 'male', dept: 'gdg', position: 'Driver', manager: 'lestari', type: 'permanent', join: '2019-02-18', ptkp: 'K/2', base: 5_700_000, allowance: 800_000, shift: true, field: true, apps: {} },
];
if (PEOPLE.length !== 50 || new Set(PEOPLE.map((p) => p.key)).size !== 50) throw new Error('PCN demo: 50 unique people expected');

/** Login of a person: `first.last@pcn.example` (the owner's real login comes from the environment). */
export function emailOf(p: Person): string {
  if (p.key === 'owner') return `direktur@${PCN_DOMAIN}`;
  const parts = p.name.toLowerCase().replace(/[^a-z ]/g, '').split(' ').filter(Boolean);
  return `${parts[0]}.${parts[parts.length - 1]}@${PCN_DOMAIN}`;
}
if (new Set(PEOPLE.map(emailOf)).size !== PEOPLE.length) throw new Error('PCN demo: duplicate login emails');
export const person = (key: string): Person => { const p = PEOPLE.find((x) => x.key === key); if (!p) throw new Error(`PCN demo: unknown person ${key}`); return p; };
/** People with a login in `app`, owner first. */
export const usersOf = (app: AppKey) => PEOPLE.filter((p) => p.apps[app] && !p.exit);
/** The same person has the same user id in every app (handy when reading audit trails side by side). */
export const userIdOf = (key: string) => pcnId(`user:${key}`);
export const employeeIdOf = (key: string) => pcnId(`employee:${key}`);
export const departmentIdOf = (key: DeptKey) => pcnId(`department:${key}`);

// ---- catalogue (Inventory owns it; Procurement copies it; CRM deals use it) ------------------------------------------
export type CatKey = 'srv' | 'net' | 'cctv' | 'pc' | 'pwr' | 'cbl';
export const CATEGORIES: readonly { key: CatKey; name: string }[] = [
  { key: 'srv', name: 'Server & Storage' }, { key: 'net', name: 'Perangkat Jaringan' }, { key: 'cctv', name: 'CCTV & Keamanan' },
  { key: 'pc', name: 'Komputer & Periferal' }, { key: 'pwr', name: 'UPS & Kelistrikan' }, { key: 'cbl', name: 'Kabel & Aksesoris' },
];
export interface Product { id: string; sku: string; name: string; cat: CatKey; unit: string; cost: number; sell: number; min: number }
const P = (sku: string, name: string, cat: CatKey, unit: string, cost: number, sell: number, min: number): Product => ({ id: pcnId(`product:${sku}`), sku, name, cat, unit, cost, sell, min });
export const PRODUCTS: readonly Product[] = [
  P('SRV-DELL-R250', 'Server Dell PowerEdge R250', 'srv', 'unit', 28_500_000, 32_900_000, 1),
  P('SRV-DELL-R650', 'Server Dell PowerEdge R650xs', 'srv', 'unit', 78_000_000, 89_500_000, 1),
  P('SRV-HPE-DL380', 'Server HPE ProLiant DL380 Gen11', 'srv', 'unit', 92_000_000, 105_000_000, 1),
  P('SRV-HPE-ML30', 'Server HPE ProLiant ML30 Gen11', 'srv', 'unit', 24_900_000, 28_700_000, 1),
  P('NAS-SYN-DS923', 'NAS Synology DS923+', 'srv', 'unit', 9_800_000, 11_600_000, 2),
  P('NAS-SYN-RS1221', 'NAS Synology RackStation RS1221+', 'srv', 'unit', 18_500_000, 21_900_000, 1),
  P('HDD-SAS-2T4', 'Hard Disk SAS 2.4TB 10K', 'srv', 'unit', 4_200_000, 5_100_000, 4),
  P('SSD-ENT-960', 'SSD Enterprise 960GB', 'srv', 'unit', 3_600_000, 4_400_000, 4),
  P('NET-SW-24G', 'Switch Managed 24 Port Gigabit', 'net', 'unit', 6_900_000, 8_200_000, 3),
  P('NET-SW-48P', 'Switch PoE 48 Port Aruba 2930F', 'net', 'unit', 38_000_000, 44_000_000, 1),
  P('NET-SW-8P', 'Switch PoE 8 Port', 'net', 'unit', 1_250_000, 1_550_000, 6),
  P('NET-FW-60F', 'Firewall FortiGate 60F', 'net', 'unit', 14_500_000, 17_400_000, 1),
  P('NET-RTR-4011', 'Router MikroTik RB4011', 'net', 'unit', 3_100_000, 3_700_000, 2),
  P('NET-AP-U6P', 'Access Point Ubiquiti U6 Pro', 'net', 'unit', 2_650_000, 3_150_000, 8),
  P('NET-AP-AP22', 'Access Point Aruba Instant On AP22', 'net', 'unit', 2_100_000, 2_550_000, 6),
  P('NET-CTRL-CK', 'Controller UniFi Cloud Key Gen2+', 'net', 'unit', 3_400_000, 4_050_000, 1),
  P('NET-SFP-10G', 'Modul SFP+ 10G SR', 'net', 'unit', 650_000, 820_000, 8),
  P('NET-RACK-42U', 'Rack Server 42U Standing', 'net', 'unit', 9_500_000, 11_400_000, 1),
  P('CCTV-IP4-DOME', 'Kamera IP 4MP Dome', 'cctv', 'unit', 980_000, 1_250_000, 20),
  P('CCTV-IP4-BUL', 'Kamera IP 4MP Bullet', 'cctv', 'unit', 1_050_000, 1_350_000, 20),
  P('CCTV-PTZ-25X', 'Kamera PTZ 25x Zoom', 'cctv', 'unit', 14_500_000, 17_500_000, 1),
  P('CCTV-NVR-32', 'NVR 32 Channel', 'cctv', 'unit', 7_800_000, 9_400_000, 2),
  P('CCTV-NVR-16', 'NVR 16 Channel', 'cctv', 'unit', 3_900_000, 4_700_000, 3),
  P('CCTV-HDD-8T', 'Hard Disk Surveillance 8TB', 'cctv', 'unit', 3_200_000, 3_900_000, 6),
  P('ACC-FACE-ZK', 'Mesin Absensi Face Recognition', 'cctv', 'unit', 3_400_000, 4_100_000, 3),
  P('ACC-DOOR-SET', 'Paket Akses Kontrol Pintu', 'cctv', 'set', 4_600_000, 5_600_000, 3),
  P('ACC-TRIPOD', 'Turnstile Tripod Gate', 'cctv', 'unit', 21_000_000, 25_500_000, 1),
  P('ALM-FIRE-16', 'Panel Alarm Kebakaran 16 Zona', 'cctv', 'unit', 8_900_000, 10_800_000, 1),
  P('NB-LEN-T14', 'Laptop Lenovo ThinkPad T14 Gen 5', 'pc', 'unit', 17_200_000, 19_900_000, 4),
  P('NB-DELL-5450', 'Laptop Dell Latitude 5450', 'pc', 'unit', 16_400_000, 18_900_000, 4),
  P('PC-DELL-7010', 'PC Dell OptiPlex 7010 SFF', 'pc', 'unit', 11_200_000, 13_100_000, 3),
  P('WS-HP-Z2', 'Workstation HP Z2 G9', 'pc', 'unit', 32_000_000, 37_500_000, 1),
  P('MON-DELL-24', 'Monitor Dell P2425H 24 inch', 'pc', 'unit', 2_600_000, 3_150_000, 8),
  P('MON-VW-55', 'Panel Video Wall 55 inch', 'pc', 'unit', 18_500_000, 22_000_000, 1),
  P('PRN-HP-M428', 'Printer HP LaserJet Pro MFP M428', 'pc', 'unit', 6_400_000, 7_600_000, 2),
  P('TAB-SAM-S9', 'Tablet Samsung Galaxy Tab S9 FE', 'pc', 'unit', 6_100_000, 7_200_000, 2),
  P('UPS-APC-3K', 'UPS APC Smart-UPS 3000VA Rack', 'pwr', 'unit', 21_500_000, 25_400_000, 1),
  P('UPS-APC-1K5', 'UPS APC Smart-UPS 1500VA', 'pwr', 'unit', 9_200_000, 10_900_000, 2),
  P('UPS-ICA-6K', 'UPS ICA 6kVA Online', 'pwr', 'unit', 26_000_000, 30_500_000, 1),
  P('PDU-RACK-8', 'PDU Rack 8 Outlet', 'pwr', 'unit', 1_450_000, 1_800_000, 6),
  P('BAT-12V-9', 'Baterai UPS 12V 9Ah', 'pwr', 'unit', 320_000, 410_000, 20),
  P('STB-3K', 'Stabilizer 3kVA', 'pwr', 'unit', 2_400_000, 2_950_000, 2),
  P('GND-KIT', 'Paket Grounding & Penangkal Petir', 'pwr', 'set', 6_800_000, 8_300_000, 1),
  P('CBL-UTP-C6', 'Kabel UTP Cat6 (roll 305 m)', 'cbl', 'roll', 2_650_000, 3_150_000, 10),
  P('CBL-FO-SM12', 'Kabel Fiber Optik SM 12 Core (roll 1 km)', 'cbl', 'roll', 9_800_000, 11_900_000, 2),
  P('CBL-NYY-3X25', 'Kabel Listrik NYY 3x2,5 mm (roll 50 m)', 'cbl', 'roll', 1_350_000, 1_650_000, 6),
  P('CON-RJ45-C6', 'Konektor RJ45 Cat6 (box 100)', 'cbl', 'box', 185_000, 240_000, 15),
  P('PATCH-C6-1M', 'Patch Cord Cat6 1 m (pak 10)', 'cbl', 'pak', 165_000, 215_000, 20),
  P('TRAY-3M', 'Cable Tray 3 m', 'cbl', 'batang', 285_000, 360_000, 20),
  P('PNL-PATCH-24', 'Patch Panel 24 Port Cat6', 'cbl', 'unit', 780_000, 980_000, 6),
];
if (PRODUCTS.length !== 50) throw new Error('PCN demo: 50 products expected');
export const productBySku = (sku: string): Product => { const p = PRODUCTS.find((x) => x.sku === sku); if (!p) throw new Error(`PCN demo: unknown SKU ${sku}`); return p; };
export const warehouseIdOf = (key: LocKey) => pcnId(`warehouse:${key}`);
export const categoryIdOf = (key: CatKey) => pcnId(`category:${key}`);

// ---- vendors (Procurement) --------------------------------------------------------------------------------------------
export interface Vendor { id: string; idx: number; code: string; name: string; cats: CatKey[]; onTime: number; reject: number; price: number; lead: number; pkp: boolean; terms: number; city: string; contact: string; blocked?: { daysAgo: number; reason: string } }
const V_FIRST = ['Mitra', 'Sinar', 'Global', 'Prima', 'Cipta', 'Graha', 'Sentra', 'Delta', 'Nusa', 'Mega'] as const;
const V_LAST: readonly [string, CatKey[]][] = [['Data Solusindo', ['srv', 'pc']], ['Jaringan Mandiri', ['net', 'cbl']], ['Visi Keamanan', ['cctv']], ['Daya Elektrika', ['pwr', 'cbl']], ['Komputindo', ['pc', 'net']]];
const V_CITIES = ['Jakarta Utara', 'Jakarta Barat', 'Tangerang', 'Bekasi', 'Jakarta Pusat', 'Surabaya', 'Bandung', 'Jakarta Selatan', 'Bogor', 'Semarang'] as const;
const V_CONTACTS = ['Andi Wijaya', 'Rina Kusuma', 'Dedi Saputra', 'Lina Marlina', 'Hendro Gunawan', 'Wati Susanti', 'Joko Purnomo', 'Ayu Lestiani', 'Benny Halim', 'Siti Aminah'] as const;
export const VENDORS: readonly Vendor[] = (() => {
  const r = prng(5150);
  const out: Vendor[] = [];
  for (let i = 0; i < 50; i++) {
    const first = V_FIRST[i % 10]!; const [last, cats] = V_LAST[Math.floor(i / 10)]!;
    const legal = i % 9 === 4 ? 'CV' : 'PT';
    const pkp = legal === 'PT';
    out.push({
      id: pcnId(`vendor:${i}`), idx: i, code: `V-${String(i + 1).padStart(3, '0')}`, name: `${legal} ${first} ${last}`, cats,
      onTime: Number((0.6 + r.next() * 0.38).toFixed(2)), reject: Number((r.next() * 0.05).toFixed(3)), price: Number((0.94 + r.next() * 0.12).toFixed(3)),
      lead: r.int(2, 9), pkp, terms: r.pick([14, 30, 30, 30, 45]), city: V_CITIES[(i * 3) % 10]!, contact: V_CONTACTS[(i * 7) % 10]!,
      ...(i === 37 ? { blocked: { daysAgo: 48, reason: 'Pengiriman UPS dua kali terlambat lebih dari dua minggu dan unit tidak sesuai spesifikasi.' } } : {}),
    });
  }
  return out;
})();

// ---- customers (CRM) --------------------------------------------------------------------------------------------------
export interface Company { id: string; key: string; name: string; industry: string; city: string; owner: string; createdDaysAgo: number; site: string }
const COMPANY_SPECS: readonly [string, string, string, string][] = [
  // name, industry, city, typical site
  ['PT Cahaya Timur Logistik', 'Logistik', 'Jakarta', 'gudang distribusi Cakung'], ['RS Medika Harapan Bunda', 'Kesehatan', 'Jakarta', 'gedung rawat inap'],
  ['PT Sinar Abadi Manufaktur', 'Manufaktur', 'Bekasi', 'pabrik Cikarang'], ['Universitas Nusantara Raya', 'Pendidikan', 'Bandung', 'kampus utama'],
  ['PT Bank Perkreditan Mitra Usaha', 'Keuangan', 'Jakarta', 'kantor cabang Kelapa Gading'], ['Hotel Griya Kencana', 'Perhotelan', 'Bandung', 'hotel Dago'],
  ['PT Samudra Teknik Utama', 'Konstruksi', 'Surabaya', 'kantor proyek Rungkut'], ['PT Arta Boga Nusantara', 'F&B', 'Jakarta', 'dapur pusat Pulogadung'],
  ['PT Lintas Data Solusi', 'Teknologi', 'Jakarta', 'ruang server Sudirman'], ['SMA Bina Insan Cendekia', 'Pendidikan', 'Depok', 'gedung sekolah'],
  ['PT Mega Retail Indonesia', 'Ritel', 'Surabaya', 'toko-toko Surabaya'], ['Klinik Utama Sehat Sentosa', 'Kesehatan', 'Bekasi', 'klinik Bekasi Barat'],
  ['PT Delta Ekspres Kargo', 'Logistik', 'Tangerang', 'hub Bandara Soekarno-Hatta'], ['PT Andalas Agro Makmur', 'Agribisnis', 'Medan', 'kantor Medan'],
  ['PT Citra Media Kreatif', 'Media', 'Jakarta', 'studio Kebon Jeruk'], ['PT Mahkota Properti Indah', 'Properti', 'Tangerang', 'apartemen BSD'],
  ['PT Nusa Indah Garmen', 'Manufaktur', 'Bandung', 'pabrik Majalaya'], ['Politeknik Teknologi Surabaya', 'Pendidikan', 'Surabaya', 'laboratorium komputer'],
  ['PT Kencana Motor Parts', 'Manufaktur', 'Bekasi', 'gudang suku cadang'], ['PT Pelita Energi Terbarukan', 'Energi', 'Jakarta', 'kantor pusat Kuningan'],
  ['PT Rajawali Farma Utama', 'Farmasi', 'Bogor', 'pabrik Citeureup'], ['PT Sejahtera Pangan Lestari', 'F&B', 'Surabaya', 'pabrik Sidoarjo'],
  ['PT Wahana Kreasi Interior', 'Properti', 'Jakarta', 'showroom Kemang'], ['PT Bahari Seafood Ekspor', 'Agribisnis', 'Surabaya', 'cold storage Tanjung Perak'],
  ['PT Kartika Tekstil Jaya', 'Manufaktur', 'Bandung', 'pabrik Cimahi'], ['Hotel Tirta Sanur Resort', 'Perhotelan', 'Denpasar', 'resort Sanur'],
  ['PT Global Mandiri Finance', 'Keuangan', 'Jakarta', 'kantor Thamrin'], ['PT Surya Gemilang Retail', 'Ritel', 'Bandung', 'gerai Bandung'],
  ['PT Puncak Jaya Konstruksi', 'Konstruksi', 'Semarang', 'kantor Semarang'], ['RSIA Kasih Ibu', 'Kesehatan', 'Bandung', 'rumah sakit Buah Batu'],
  ['PT Indo Kemasan Prima', 'Manufaktur', 'Tangerang', 'pabrik Balaraja'], ['PT Graha Sentosa Medika', 'Kesehatan', 'Surabaya', 'laboratorium klinik'],
  ['Yayasan Pendidikan Harapan', 'Pendidikan', 'Jakarta', 'sekolah Cempaka Putih'], ['PT Mutiara Cargo Line', 'Logistik', 'Surabaya', 'depo Margomulyo'],
  ['PT Dharma Konsultan', 'Jasa Profesional', 'Jakarta', 'kantor Setiabudi'], ['PT Bintang Elektrik Nusantara', 'Manufaktur', 'Bekasi', 'pabrik Jababeka'],
  ['PT Tirta Kencana Hotel', 'Perhotelan', 'Yogyakarta', 'hotel Malioboro'], ['PT Mitra Karya Mandiri', 'Konstruksi', 'Jakarta', 'kantor Cawang'],
  ['PT Bumi Hijau Lestari', 'Agribisnis', 'Palembang', 'kantor Palembang'], ['PT Sumber Rejeki Pangan', 'F&B', 'Bandung', 'gudang Soekarno-Hatta'],
  ['Koperasi Karyawan Sentosa', 'Keuangan', 'Bekasi', 'kantor koperasi'], ['PT Anugerah Logam Perkasa', 'Manufaktur', 'Surabaya', 'pabrik Gresik'],
  ['PT Kreasi Digital Nusa', 'Teknologi', 'Bandung', 'kantor Dago'], ['PT Permata Gizi Catering', 'F&B', 'Jakarta', 'dapur Pluit'],
  ['PT Teknologi Cipta Integra', 'Teknologi', 'Jakarta', 'kantor Kemayoran'], ['Hotel Griya Asri', 'Perhotelan', 'Semarang', 'hotel Simpang Lima'],
  ['PT Harapan Sehat Farmasi', 'Farmasi', 'Jakarta', 'gudang farmasi Cakung'], ['PT Mandala Port Services', 'Logistik', 'Jakarta', 'terminal Tanjung Priok'],
  ['PT Sentosa Plaza Mall', 'Properti', 'Surabaya', 'mal Surabaya Barat'], ['Pemkot Bandung (Dinas Kominfo)', 'Pemerintahan', 'Bandung', 'command center'],
];
const SALES_KEYS = ['yoga', 'citra', 'ferry', 'intan', 'dimas', 'reza'] as const;
export const COMPANIES: readonly Company[] = (() => {
  const r = prng(7101);
  return COMPANY_SPECS.map(([name, industry, city, site], i) => ({
    id: pcnId(`company:${i}`), key: `c${i}`, name, industry, city, site,
    owner: i % 11 === 5 ? 'bambang' : SALES_KEYS[i % SALES_KEYS.length]!, createdDaysAgo: r.int(120, 200),
  }));
})();
if (COMPANIES.length !== 50) throw new Error('PCN demo: 50 companies expected');
const C_FIRST = ['Agus', 'Rina', 'Budi', 'Dewi', 'Hendra', 'Lestari', 'Fajar', 'Maya', 'Joko', 'Ratna', 'Irfan', 'Siti', 'Andi', 'Wulan', 'Rizky', 'Nadia', 'Teguh', 'Indah', 'Arif', 'Fitri', 'Eko', 'Yuni', 'Doni', 'Sinta'] as const;
const C_LAST = ['Santoso', 'Wijaya', 'Kurniawan', 'Hartono', 'Saputra', 'Lubis', 'Siregar', 'Nugroho', 'Setiawan', 'Gunawan', 'Halim', 'Simanjuntak', 'Utami', 'Rahman', 'Susanto'] as const;
const C_POSITIONS = ['IT Manager', 'Kepala Bagian Umum', 'Procurement Officer', 'Direktur Operasional', 'Facility Manager', 'Kepala Keamanan', 'Staf IT'] as const;
const companySlug = (name: string) => name.replace(/^(PT|CV|RS|RSIA|SMA) /, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** Contact persons of a customer (CRM contacts; the first one is the Projects client contact). Fictional. */
export function companyContacts(c: Company): { id: string; firstName: string; lastName: string; position: string; email: string; phone: string }[] {
  const ci = COMPANIES.indexOf(c);
  return Array.from({ length: ci % 3 === 0 ? 2 : 1 }, (_, k) => {
    const firstName = C_FIRST[(ci * 5 + k * 7) % C_FIRST.length]!, lastName = C_LAST[(ci * 3 + k * 11) % C_LAST.length]!;
    return { id: pcnId(`contact:${ci}:${k}`), firstName, lastName, position: C_POSITIONS[(ci + k) % C_POSITIONS.length]!,
      email: `${firstName.toLowerCase()}.${lastName.toLowerCase()}@${companySlug(c.name)}.example`, phone: `+62 812 555 ${String(1000 + ci * 37 + k).slice(-4)}` };
  });
}

// ---- the simulated story ---------------------------------------------------------------------------------------------
export type DealStage = 'prospecting' | 'qualification' | 'proposal' | 'negotiation' | 'won' | 'lost';
export interface DealItem { sku: string; quantity: number; unitPrice: number }
export interface Deal {
  id: string; idx: number; title: string; company: Company; contactIdx: number; owner: string; stage: DealStage; value: number;
  createdAt: number; closedAt: number | null; expectedClose: string; lostReason: string | null;
  kind: DealKind; needsProject: boolean; items: DealItem[]; warehouse: LocKey | null;
  /** Won deals: the goods issue in Inventory and the project in Projects. */
  issue: StockDoc | null; project: Project | null;
}
type DealKind = 'cctv' | 'network' | 'server' | 'access' | 'fiber' | 'videowall' | 'devices' | 'power';
const KIND_TITLE: Record<DealKind, string> = {
  cctv: 'Instalasi CCTV IP {n} titik {site}', network: 'Upgrade jaringan LAN & Wi-Fi {site}', server: 'Ruang server & virtualisasi {site}',
  access: 'Akses kontrol & absensi wajah {site}', fiber: 'Backbone fiber optik {site}', videowall: 'Video wall ruang kontrol {site}',
  devices: 'Pengadaan laptop & PC {n} unit', power: 'UPS & kelistrikan ruang server {site}',
};
/** Bill of materials per deal kind: [sku, min, max] (CCTV counts follow `n`). */
const KIND_BOM: Record<DealKind, readonly [string, number, number][]> = {
  cctv: [['CCTV-IP4-DOME', 8, 24], ['CCTV-IP4-BUL', 6, 16], ['CCTV-NVR-32', 1, 1], ['CCTV-HDD-8T', 2, 4], ['NET-SW-8P', 2, 4], ['CBL-UTP-C6', 3, 8]],
  network: [['NET-SW-24G', 2, 5], ['NET-AP-U6P', 6, 16], ['NET-FW-60F', 1, 1], ['CBL-UTP-C6', 4, 10], ['PNL-PATCH-24', 2, 5], ['PATCH-C6-1M', 4, 10]],
  server: [['SRV-DELL-R650', 1, 2], ['NAS-SYN-RS1221', 1, 1], ['HDD-SAS-2T4', 4, 8], ['NET-RACK-42U', 1, 1], ['UPS-APC-3K', 1, 1], ['PDU-RACK-8', 2, 2]],
  access: [['ACC-DOOR-SET', 3, 8], ['ACC-FACE-ZK', 2, 5], ['ACC-TRIPOD', 1, 2], ['CBL-UTP-C6', 2, 4]],
  fiber: [['CBL-FO-SM12', 1, 3], ['NET-SFP-10G', 4, 8], ['NET-SW-24G', 2, 3], ['TRAY-3M', 10, 30]],
  videowall: [['MON-VW-55', 4, 6], ['WS-HP-Z2', 1, 1], ['UPS-APC-1K5', 1, 2], ['CCTV-PTZ-25X', 1, 2]],
  devices: [['NB-LEN-T14', 5, 15], ['NB-DELL-5450', 3, 10], ['MON-DELL-24', 5, 15], ['PRN-HP-M428', 1, 2]],
  power: [['UPS-ICA-6K', 1, 2], ['BAT-12V-9', 16, 32], ['STB-3K', 1, 2], ['GND-KIT', 1, 1], ['CBL-NYY-3X25', 2, 4]],
};
/** Installation material the project team asks Procurement for (not in the deal's goods). */
const KIND_MATERIAL: Record<DealKind, readonly [string, string, number, number][]> = {
  cctv: [['CON-RJ45-C6', 'Konektor RJ45 untuk titik kamera', 2, 4], ['TRAY-3M', 'Cable tray jalur kabel kamera', 10, 20], ['BAT-12V-9', 'Baterai cadangan NVR', 4, 8], ['PNL-PATCH-24', 'Patch panel rak NVR', 1, 2]],
  network: [['CON-RJ45-C6', 'Konektor RJ45 terminasi', 3, 6], ['TRAY-3M', 'Cable tray jalur backbone', 12, 24], ['NET-SFP-10G', 'Modul SFP uplink', 2, 4], ['PDU-RACK-8', 'PDU rak jaringan', 1, 2]],
  server: [['SSD-ENT-960', 'SSD cache storage', 2, 4], ['PATCH-C6-1M', 'Patch cord rak server', 3, 6], ['CBL-NYY-3X25', 'Kabel daya rak', 1, 2]],
  access: [['CON-RJ45-C6', 'Konektor RJ45 controller pintu', 1, 2], ['CBL-NYY-3X25', 'Kabel daya kunci magnet', 1, 3]],
  fiber: [['PNL-PATCH-24', 'Patch panel ujung gedung', 2, 4], ['PATCH-C6-1M', 'Patch cord ruang panel', 2, 4]],
  videowall: [['PATCH-C6-1M', 'Patch cord ruang kontrol', 2, 3], ['PDU-RACK-8', 'PDU meja kontrol', 1, 2]],
  devices: [],
  power: [['CBL-NYY-3X25', 'Kabel daya tambahan', 2, 4], ['PDU-RACK-8', 'PDU distribusi', 2, 4]],
};
const LOST_REASONS = ['Harga kompetitor lebih murah', 'Anggaran klien dipangkas', 'Proyek ditunda ke tahun depan', 'Klien memilih vendor existing'] as const;

export interface Project {
  id: string; code: string; name: string; deal: Deal | null; company: Company | null; status: 'planning' | 'active' | 'on_hold' | 'completed' | 'cancelled';
  startDate: string; targetDate: string; createdAt: number; completedAt: number | null; manager: string; members: string[]; contractValue: number | null;
  budgetMinutes: number; health: 'ok' | 'attention' | 'risk'; statusReason: string | null; description: string; kind: DealKind | 'internal';
  needs: MaterialNeed[];
}
export interface MaterialNeed { id: string; project: Project; sku: string; description: string; quantity: number; unit: string; neededBy: string; createdAt: number; createdBy: string; status: 'open' | 'requested' | 'ordered' | 'received'; request: PurchaseRequest | null }

export interface PurchaseRequest {
  id: string; number: string; status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'ordered' | 'cancelled'; department: string; neededBy: string; reason: string; notes: string | null;
  creator: string; createdAt: number; submittedAt: number | null; decidedBy: string | null; decidedAt: number | null; rejectionReason: string | null; selectionReason: string | null;
  lines: { id: string; lineNo: number; sku: string; quantity: number; estimatedPrice: number }[];
  project: Project | null; needs: MaterialNeed[]; wh: LocKey; quotes: Quotation[]; order: PurchaseOrder | null; selectedAt: number | null;
}
export interface Quotation { id: string; number: string; vendor: Vendor; at: number; lead: number; prices: (number | null)[]; status: 'open' | 'selected' | 'lost'; recorder: string; reference: string }
export interface PurchaseOrder {
  id: string; number: string; status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'sent' | 'partially_received' | 'received' | 'closed' | 'cancelled';
  vendor: Vendor; wh: LocKey; request: PurchaseRequest | null; quotation: Quotation | null; orderDate: string; expectedDate: string; creator: string; createdAt: number;
  lines: { id: string; lineNo: number; sku: string; quantity: number; unitPrice: number; discountBp: number; receivedQty: number; rejectedQty: number }[];
  total: number; requiresOwner: boolean; submittedAt: number | null; managerApprovedBy: string | null; managerApprovedAt: number | null; ownerApprovedAt: number | null;
  rejectedAt: number | null; rejectionReason: string | null; sentAt: number | null; closedAt: number | null; closeReason: string | null; cancelledAt: number | null; cancelReason: string | null;
  notes: string | null; receipts: GoodsReceipt[]; rating: { quality: number; service: number; comment: string; at: number } | null; onTime: boolean;
}
export interface GoodsReceipt {
  id: string; number: string; order: PurchaseOrder; date: string; at: number; deliveryNote: string; creator: string;
  lines: { orderLineId: string; sku: string; accepted: number; rejected: number; reason: string | null }[];
  /** The stock receipt it became in Inventory (null: not sent, e.g. nothing accepted). */
  stock: StockDoc | null;
}
export type StockType = 'receipt' | 'issue' | 'transfer' | 'adjustment' | 'count';
export interface StockDoc {
  id: string; number: string; type: StockType; status: 'draft' | 'submitted' | 'posted' | 'rejected' | 'cancelled'; wh: LocKey; to: LocKey | null; at: number; postedAt: number | null;
  by: string; postedBy: string | null; reference: string | null; partner: string | null; notes: string | null; reason: 'damaged' | 'lost' | 'count_difference' | 'other' | null;
  lines: { sku: string; quantity: number; counted?: number; system?: number; unitCost?: number | null }[]; sourceKey: string | null;
  rejectionReason: string | null; cancel: { at: number; reason: string } | null;
}
export interface DmsDoc {
  id: string; number: string; category: 'KTR' | 'SOP' | 'KBJ' | 'LGL' | 'KEU' | 'SRT' | 'TPL'; title: string; dept: DeptKey; owner: string; createdAt: number;
  status: 'published' | 'in_review' | 'draft'; versions: number; expiresAt: string | null; tags: string[]; summary: string;
  link: { app: 'crm'; entity: 'deal'; id: string } | { app: 'procurement'; entity: 'order'; id: string } | { app: 'hr'; entity: 'employee'; id: string } | null;
  linkedAt: number | null; linkedBy: string | null;
}
export interface PcnWorld {
  now: number; today: string; today0: number; t0: number;
  deals: Deal[]; projects: Project[]; needs: MaterialNeed[]; requests: PurchaseRequest[]; orders: PurchaseOrder[]; receipts: GoodsReceipt[];
  stock: StockDoc[]; documents: DmsDoc[];
}

/**
 * The simulated "now": 08:00 WIB of the seeding day (or 20:00 the evening before when seeding earlier), so every app
 * seeded on the same day sees the same story whatever the minute it runs.
 */
export function pcnNow(real: Date): number {
  const d0 = startOfDayWib(real.getTime());
  return real.getTime() >= d0 + 8 * HOUR ? d0 + 8 * HOUR : d0 - 4 * HOUR;
}

const PROJECT_STEPS = ['Survei lokasi & kebutuhan', 'Desain teknis & BoQ', 'Pengadaan material', 'Penerimaan & QC perangkat', 'Instalasi & penarikan kabel', 'Konfigurasi sistem', 'Uji fungsi & commissioning', 'BAST & pelatihan pengguna'] as const;
export { PROJECT_STEPS };

export function buildWorld(real: Date): PcnWorld {
  const r = prng(20261206);
  const now = pcnNow(real);
  const today0 = startOfDayWib(now);
  const today = wibDate(now);
  const t0 = today0 - 185 * DAY;
  const clampPast = (t: number) => Math.min(t, now - 10 * MIN);

  // ---- deals ----------------------------------------------------------------------------------------------------
  const plan: DealStage[] = [
    ...Array<DealStage>(6).fill('prospecting'), ...Array<DealStage>(6).fill('qualification'), ...Array<DealStage>(7).fill('proposal'),
    ...Array<DealStage>(6).fill('negotiation'), ...Array<DealStage>(20).fill('won'), ...Array<DealStage>(5).fill('lost'),
  ];
  const kinds: DealKind[] = ['cctv', 'network', 'server', 'access', 'fiber', 'videowall', 'devices', 'power'];
  // Won deals: oldest first, spread over the last six months; 4 of the 20 are goods-only (devices).
  const wonKinds: DealKind[] = ['cctv', 'network', 'devices', 'server', 'cctv', 'access', 'network', 'fiber', 'devices', 'power', 'cctv', 'videowall', 'network', 'server', 'devices', 'cctv', 'access', 'network', 'devices', 'cctv'];
  const wonAgo = [168, 160, 152, 141, 133, 124, 112, 103, 96, 88, 77, 69, 58, 47, 39, 30, 22, 14, 7, 3];
  const companyOrder = r.shuffle(COMPANIES);
  const deals: Deal[] = plan.map((stage, i) => {
    const company = companyOrder[i % companyOrder.length]!;
    const wonIdx = stage === 'won' ? plan.slice(0, i).filter((s) => s === 'won').length : -1;
    const kind = wonIdx >= 0 ? wonKinds[wonIdx]! : r.pick(kinds);
    const n = kind === 'cctv' ? r.pick([16, 24, 32, 40, 48]) : kind === 'devices' ? r.pick([15, 20, 25, 30, 40]) : 0;
    const items: DealItem[] = KIND_BOM[kind].map(([sku, lo, hi]) => {
      const p = productBySku(sku);
      let q = r.int(lo, hi);
      if (kind === 'cctv' && sku === 'CCTV-IP4-DOME') q = Math.ceil(n * 0.6);
      if (kind === 'cctv' && sku === 'CCTV-IP4-BUL') q = n - Math.ceil(n * 0.6);
      if (kind === 'devices' && sku === 'NB-LEN-T14') q = Math.ceil(n * 0.6);
      if (kind === 'devices' && sku === 'NB-DELL-5450') q = n - Math.ceil(n * 0.6);
      if (kind === 'devices' && sku === 'MON-DELL-24') q = Math.ceil(n / 2);
      return { sku, quantity: Math.max(1, q), unitPrice: Math.round((p.sell * (0.95 + r.next() * 0.05)) / 1000) * 1000 };
    });
    const goods = items.reduce((s, x) => s + x.quantity * x.unitPrice, 0);
    const needsProject = kind !== 'devices';
    const value = Math.round((goods * (needsProject ? 1.22 + r.next() * 0.1 : 1)) / 500_000) * 500_000;
    const owner = r.next() < 0.85 ? company.owner : r.pick(SALES_KEYS);
    let createdAt: number; let closedAt: number | null = null; let expected: string;
    if (stage === 'won') {
      closedAt = workTime(today0 - wonAgo[wonIdx]! * DAY, r);
      createdAt = closedAt - r.int(20, 55) * DAY;
      expected = wibDate(closedAt + r.int(-5, 5) * DAY);
    } else if (stage === 'lost') {
      closedAt = workTime(today0 - r.int(10, 150) * DAY, r);
      createdAt = closedAt - r.int(20, 50) * DAY;
      expected = wibDate(closedAt + r.int(-5, 10) * DAY);
    } else {
      createdAt = workTime(today0 - r.int(4, 90) * DAY, r);
      const late = stage === 'negotiation' && i % 3 === 0;
      expected = wibDate(today0 + (late ? -r.int(2, 8) : r.int(3, 75)) * DAY);
    }
    const site = company.site;
    const title = KIND_TITLE[kind].replace('{n}', String(n)).replace('{site}', site);
    return {
      id: pcnId(`deal:${i}`), idx: i, title, company, contactIdx: 0, owner, stage, value, createdAt: clampPast(createdAt), closedAt: closedAt === null ? null : clampPast(closedAt),
      expectedClose: expected, lostReason: stage === 'lost' ? r.pick(LOST_REASONS) : null, kind, needsProject: stage !== 'lost' && needsProject,
      items: stage === 'won' || stage === 'negotiation' || stage === 'proposal' ? items : [], warehouse: null, issue: null, project: null,
    };
  });
  const whOf = (c: Company): LocKey => (['Surabaya', 'Denpasar', 'Semarang', 'Yogyakarta'].includes(c.city) ? 'sby' : c.city === 'Bandung' ? 'bdg' : 'jkt');
  for (const d of deals) if (d.items.length) d.warehouse = whOf(d.company);

  // ---- projects -------------------------------------------------------------------------------------------------
  const PMS = ['dian', 'arief', 'sekar', 'hendra'] as const;
  const TECHS = ['agus', 'joko', 'galih', 'bayu', 'irfan', 'fikri', 'yusuf', 'oki', 'rendy', 'gilang', 'wulan', 'hana'] as const;
  const usedCodes = new Set<string>();
  const codeFor = (name: string) => {
    const words = name.replace(/^(PT|CV|RS|RSIA|SMA)\s+/, '').split(/\s+/).filter((w) => /^[A-Za-z]/.test(w));
    let base = words.map((w) => w[0]!.toUpperCase()).join('').slice(0, 4);
    if (base.length < 2) base = (words[0] ?? 'PRJ').slice(0, 3).toUpperCase();
    let code = base; let k = 2;
    while (usedCodes.has(code)) code = `${base}${k++}`;
    usedCodes.add(code);
    return code;
  };
  const projects: Project[] = [];
  const wonProjectDeals = deals.filter((d) => d.stage === 'won' && d.needsProject);
  wonProjectDeals.forEach((d, i) => {
    const startMs = d.closedAt! + r.int(3, 7) * DAY;
    const durationDays = d.kind === 'server' || d.kind === 'fiber' ? r.int(45, 70) : r.int(25, 50);
    const targetMs = startMs + durationDays * DAY;
    const daysSinceWon = Math.round((today0 - d.closedAt!) / DAY);
    let status: Project['status'] = targetMs < today0 - 5 * DAY ? 'completed' : startMs > now ? 'planning' : 'active';
    let statusReason: string | null = null;
    let health: Project['health'] = 'ok';
    if (status === 'active' && i % 5 === 2) health = 'attention';
    if (status === 'active' && i === wonProjectDeals.length - 6) health = 'risk';
    if (status === 'active' && i === wonProjectDeals.length - 5) { status = 'on_hold'; statusReason = 'Menunggu kesiapan ruang server dari pihak klien (renovasi belum selesai).'; }
    if (daysSinceWon < 4) status = 'planning';
    const manager = PMS[i % PMS.length]!;
    const team = r.shuffle(TECHS.filter((t) => !(t === 'rendy' && whOf(d.company) !== 'sby') && !(t === 'gilang' && whOf(d.company) !== 'bdg'))).slice(0, r.int(3, 5));
    const p: Project = {
      id: pcnId(`project:deal:${d.idx}`), code: codeFor(d.company.name), name: d.title, deal: d, company: d.company, status, health, statusReason,
      startDate: wibDate(startMs), targetDate: wibDate(targetMs), createdAt: d.closedAt! + 5 * MIN, completedAt: status === 'completed' ? clampPast(targetMs - r.int(0, 4) * DAY) : null,
      manager, members: [manager, ...team], contractValue: d.value, budgetMinutes: Math.round(durationDays * team.length * 0.45) * 8 * 60, kind: d.kind,
      description: `Proyek dari deal CRM "${d.title}" untuk ${d.company.name}. Ruang lingkup: pengiriman perangkat, instalasi, konfigurasi, uji fungsi, BAST dan pelatihan pengguna.`,
      needs: [],
    };
    d.project = p;
    projects.push(p);
  });
  const INTERNAL: [string, string, string, number, number, Project['status'], string | null][] = [
    ['ISO27', 'Sertifikasi ISO 27001 PCN', 'Persiapan audit sertifikasi keamanan informasi: kebijakan, risk assessment, dan pelatihan karyawan.', 75, 60, 'active', null],
    ['RNVSR', 'Renovasi ruang server kantor pusat', 'Penataan ulang rak, kelistrikan dan pendingin ruang server internal Jakarta.', 40, 25, 'completed', null],
    ['SOPINS', 'Standarisasi SOP instalasi lapangan', 'Menyusun SOP instalasi CCTV, jaringan dan K3 untuk seluruh teknisi.', 50, 20, 'active', null],
    ['TRNQ4', 'Pelatihan sertifikasi teknisi Q4', 'Program pelatihan dan ujian sertifikasi vendor untuk tim teknisi.', 20, 40, 'planning', null],
  ];
  for (const [code, name, description, ago, dur, status, reason] of INTERNAL) {
    usedCodes.add(code);
    const startMs = today0 - ago * DAY;
    const manager = code === 'TRNQ4' || code === 'SOPINS' ? 'hendra' : 'sekar';
    projects.push({
      id: pcnId(`project:internal:${code}`), code, name, deal: null, company: null, status, health: 'ok', statusReason: reason,
      startDate: wibDate(status === 'planning' ? today0 + 10 * DAY : startMs), targetDate: wibDate((status === 'planning' ? today0 + 10 * DAY : startMs) + dur * DAY),
      createdAt: clampPast(startMs - 5 * DAY), completedAt: status === 'completed' ? clampPast(startMs + dur * DAY) : null, manager,
      members: [manager, ...r.shuffle(TECHS).slice(0, 3)], contractValue: null, budgetMinutes: dur * 3 * 8 * 60, kind: 'internal', description, needs: [],
    });
  }

  // ---- material needs (50) ----------------------------------------------------------------------------------------
  const needs: MaterialNeed[] = [];
  const needProjects = projects.filter((p) => p.kind !== 'internal' && p.status !== 'planning');
  let round = 0;
  while (needs.length < 50 && round < 6) {
    for (const p of needProjects) {
      if (needs.length >= 50) break;
      const mats = KIND_MATERIAL[p.kind as DealKind];
      const m = mats[round % Math.max(1, mats.length)];
      if (!m || p.needs.some((n) => n.sku === m[0])) continue;
      const prod = productBySku(m[0]);
      const created = Math.max(p.createdAt + r.int(1, 6) * DAY, Date.parse(`${p.startDate}T02:00:00Z`));
      const need: MaterialNeed = {
        id: pcnId(`need:${p.code}:${m[0]}`), project: p, sku: m[0], description: m[1], quantity: r.int(m[2], m[3]), unit: prod.unit,
        neededBy: wibDate(created + r.int(7, 14) * DAY), createdAt: clampPast(created), createdBy: p.manager, status: 'open', request: null,
      };
      p.needs.push(need); needs.push(need);
    }
    round++;
  }
  // Internal project needs (the server room renovation) fill up to 50 when the deal projects are fewer.
  for (const [sku, desc] of [['NET-RACK-42U', 'Rak server baru'], ['PDU-RACK-8', 'PDU rak internal'], ['UPS-APC-3K', 'UPS rak internal'], ['CBL-NYY-3X25', 'Kabel daya ruang server'], ['PATCH-C6-1M', 'Patch cord rak internal']] as const) {
    if (needs.length >= 50) break;
    const p = projects.find((x) => x.code === 'RNVSR')!;
    const created = Date.parse(`${p.startDate}T02:00:00Z`) + DAY;
    const need: MaterialNeed = { id: pcnId(`need:RNVSR:${sku}`), project: p, sku, description: desc, quantity: sku === 'PATCH-C6-1M' ? 4 : sku === 'CBL-NYY-3X25' ? 2 : 1, unit: productBySku(sku).unit, neededBy: wibDate(created + 10 * DAY), createdAt: clampPast(created), createdBy: p.manager, status: 'open', request: null };
    p.needs.push(need); needs.push(need);
  }

  // ---- procurement: 50 requests and 50 orders --------------------------------------------------------------------
  const requests: PurchaseRequest[] = [];
  const orders: PurchaseOrder[] = [];
  const receipts: GoodsReceipt[] = [];
  const numbered: { kind: 'pr' | 'rfq' | 'po' | 'gr'; t: number; set: (n: string) => void }[] = [];
  const lastPrice = new Map<string, number>();
  const usable = (cat: CatKey, t: number) => VENDORS.filter((v) => v.cats.includes(cat) && !(v.blocked && t >= today0 - v.blocked.daysAgo * DAY));
  const REJECT = ['Kemasan rusak saat diterima', 'Tidak sesuai spesifikasi', 'Unit mati saat uji awal'] as const;
  const PR_REJECT = ['Gunakan stok gudang Surabaya yang masih ada', 'Jumlah melebihi kebutuhan proyek, mohon direvisi', 'Anggaran bulan ini sudah habis, ajukan ulang bulan depan'] as const;
  const sumTotal = (lines: { quantity: number; unitPrice: number; discountBp: number }[], pkp: boolean) => {
    const net = lines.reduce((s, l) => s + Math.round((l.quantity * l.unitPrice * (10_000 - l.discountBp)) / 10_000), 0);
    return net + (pkp ? Math.round((net * 1100) / 10_000) : 0);
  };
  type Stop = 'draft' | 'submitted' | 'rejected' | 'approved' | 'quoting' | 'selected' | 'po_draft' | 'po_rejected' | 'po_submitted' | 'po_manager' | 'po_approved' | 'full' | 'late';

  function runOrder(o: { creator: string; vendor: Vendor; wh: LocKey; t: number; lines: { sku: string; quantity: number; unitPrice: number }[]; request: PurchaseRequest | null; quotation: Quotation | null; lead: number; stop: Stop; notes?: string | null; pace?: number; split?: boolean }): PurchaseOrder {
    const H = (a: number, b: number) => Math.max(1, Math.round(r.int(a, b) * (o.pace ?? 1))) * HOUR;
    const lines = o.lines.map((l, i) => ({ id: pcnId(`po-line:${orders.length}:${i}`), lineNo: i + 1, ...l, discountBp: l.quantity * l.unitPrice >= 20_000_000 && r.next() < 0.4 ? r.pick([200, 300, 500]) : 0, receivedQty: 0, rejectedQty: 0 }));
    const total = sumTotal(lines, o.vendor.pkp);
    const po: PurchaseOrder = {
      id: pcnId(`po:${orders.length}`), number: '', status: 'draft', vendor: o.vendor, wh: o.wh, request: o.request, quotation: o.quotation, orderDate: wibDate(o.t),
      expectedDate: wibDate(o.t + o.lead * DAY), creator: o.creator, createdAt: o.t, lines, total, requiresOwner: false, submittedAt: null, managerApprovedBy: null, managerApprovedAt: null,
      ownerApprovedAt: null, rejectedAt: null, rejectionReason: null, sentAt: null, closedAt: null, closeReason: null, cancelledAt: null, cancelReason: null, notes: o.notes ?? null,
      receipts: [], rating: null, onTime: true,
    };
    orders.push(po);
    numbered.push({ kind: 'po', t: o.t, set: (n) => { po.number = n; } });
    if (o.stop === 'po_draft') return po;
    const tSubmit = o.t + H(1, 5); if (tSubmit > now) return po;
    Object.assign(po, { status: 'submitted', submittedAt: tSubmit, requiresOwner: total > 50_000_000 });
    if (o.stop === 'po_submitted') return po;
    const tMgr = tSubmit + H(2, 20);
    if (o.stop === 'po_rejected') { Object.assign(po, { status: 'rejected', rejectedAt: Math.min(tMgr, now - HOUR), rejectionReason: 'Harga per unit di atas penawaran bulan lalu, mohon dinegosiasi ulang' }); return po; }
    if (tMgr > now) return po;
    Object.assign(po, { managerApprovedBy: o.creator === 'yudi' ? 'ratna' : 'yudi', managerApprovedAt: tMgr });
    let tApproved = tMgr;
    if (po.requiresOwner) {
      if (o.stop === 'po_manager') return po;
      const tOwner = tMgr + H(2, 26); if (tOwner > now) return po;
      po.ownerApprovedAt = tOwner; tApproved = tOwner;
    }
    po.status = 'approved';
    for (const l of lines) lastPrice.set(l.sku, l.unitPrice);
    if (o.stop === 'po_approved') return po;
    const tSent = tApproved + H(1, 18); if (tSent > now) return po;
    Object.assign(po, { status: 'sent', sentAt: tSent });
    if (o.stop === 'late') return po;
    const expectedMs = Date.parse(`${po.expectedDate}T00:00:00Z`) - WIB;
    po.onTime = o.split ? true : r.next() < o.vendor.onTime;
    const first = Math.max(workTime(expectedMs + (po.onTime ? -r.int(0, Math.min(2, o.lead)) : r.int(1, 8)) * DAY, r), tSent + 2 * HOUR);
    const deliveries = o.split ? [first, first + r.int(12, 15) * DAY] : [first];
    let last = tSent;
    deliveries.forEach((t, k) => {
      if (t > now - HOUR) return;
      const gr: GoodsReceipt = {
        id: pcnId(`gr:${po.id}:${k}`), number: '', order: po, date: wibDate(t), at: t, deliveryNote: `SJ/${o.vendor.code.slice(2)}/${wibDate(t).slice(2, 7).replace('-', '')}/${r.int(100, 999)}`,
        creator: o.wh === 'sby' ? 'hadi' : o.wh === 'bdg' ? 'asep' : r.pick(['lestari', 'budi', 'slamet']), lines: [], stock: null,
      };
      // Warehouse staff at the branches have no Procurement login: their receipts are recorded by the warehouse head.
      if (!person(gr.creator).apps.procurement) gr.creator = 'lestari';
      for (const l of lines) {
        const left = l.quantity - l.receivedQty; if (left <= 0) continue;
        const acc = o.split && k === 0 ? Math.max(1, Math.floor(l.quantity * 0.6)) : left;
        const rej = r.next() < o.vendor.reject * 3 ? Math.max(1, Math.round(l.quantity * 0.05)) : 0;
        l.receivedQty += acc; l.rejectedQty += rej;
        gr.lines.push({ orderLineId: l.id, sku: l.sku, accepted: acc, rejected: rej, reason: rej ? r.pick(REJECT) : null });
      }
      if (!gr.lines.length) return;
      po.receipts.push(gr); receipts.push(gr);
      numbered.push({ kind: 'gr', t, set: (n) => { gr.number = n; } });
      last = t;
    });
    if (lines.every((l) => l.receivedQty >= l.quantity)) po.status = 'received';
    else if (lines.some((l) => l.receivedQty > 0)) po.status = 'partially_received';
    if (po.status === 'received' && last + 2 * DAY < now && r.next() < 0.7) {
      const rejected = lines.some((l) => l.rejectedQty > 0);
      po.rating = { quality: rejected ? r.int(2, 3) : r.int(4, 5), service: po.onTime ? r.int(4, 5) : r.int(2, 3), at: last + r.int(1, 2) * DAY,
        comment: !rejected && po.onTime ? r.pick(['Barang sesuai, pengiriman tepat waktu', 'Respons cepat, kemasan rapi', 'Kualitas baik, dokumen lengkap']) : r.pick(['Pengiriman terlambat beberapa hari', 'Ada unit rusak, perlu dikirim ulang', 'Komunikasi lambat saat ditanya status']) };
    }
    return po;
  }

  function runRequest(p: { t: number; creator: string; stop: Stop; lines: { sku: string; quantity: number }[]; dept: string; reason: string; wh: LocKey; project?: Project; needs?: MaterialNeed[]; quotes?: number; pace?: number; notes?: string | null }): PurchaseRequest {
    const H = (a: number, b: number) => Math.max(1, Math.round(r.int(a, b) * (p.pace ?? 1))) * HOUR;
    const idx = requests.length;
    const pr: PurchaseRequest = {
      id: pcnId(`pr:${idx}`), number: '', status: 'draft', department: p.dept, neededBy: wibDate(p.t + r.int(7, 18) * DAY), reason: p.reason, notes: p.notes ?? null,
      creator: p.creator, createdAt: p.t, submittedAt: null, decidedBy: null, decidedAt: null, rejectionReason: null, selectionReason: null,
      lines: p.lines.map((l, i) => ({ id: pcnId(`pr-line:${idx}:${i}`), lineNo: i + 1, sku: l.sku, quantity: l.quantity, estimatedPrice: Math.round((lastPrice.get(l.sku) ?? productBySku(l.sku).cost) / 1000) * 1000 })),
      project: p.project ?? null, needs: p.needs ?? [], wh: p.wh, quotes: [], order: null, selectedAt: null,
    };
    requests.push(pr);
    numbered.push({ kind: 'pr', t: p.t, set: (n) => { pr.number = n; } });
    for (const n of pr.needs) { n.request = pr; n.status = 'requested'; }
    if (p.stop === 'draft') return pr;
    const tSubmit = p.t + H(1, 6); if (tSubmit > now) return pr;
    Object.assign(pr, { status: 'submitted', submittedAt: tSubmit });
    if (p.stop === 'submitted') return pr;
    const who = p.creator === 'yudi' ? 'ratna' : 'yudi';
    const tDecide = tSubmit + H(2, 24); if (tDecide > now) return pr;
    if (p.stop === 'rejected') {
      Object.assign(pr, { status: 'rejected', decidedBy: who, decidedAt: tDecide, rejectionReason: r.pick(PR_REJECT) });
      for (const n of pr.needs) { n.request = null; n.status = 'open'; }
      return pr;
    }
    Object.assign(pr, { status: 'approved', decidedBy: who, decidedAt: tDecide });
    if (p.stop === 'approved') return pr;
    const cat = productBySku(pr.lines[0]!.sku).cat;
    const candidates = r.shuffle(usable(cat, tDecide));
    const nQuotes = Math.min(candidates.length, p.quotes ?? r.int(2, 3));
    pr.quotes = candidates.slice(0, nQuotes).map((v, k) => {
      const t = tDecide + (k + 1) * H(6, 28);
      const q: Quotation = {
        id: pcnId(`rfq:${idx}:${k}`), number: '', vendor: v, at: t, lead: Math.max(1, v.lead + r.int(-1, 2)), status: 'open', recorder: r.pick(['maya', 'fajar', 'nanda']),
        prices: pr.lines.map((l, li) => (pr.lines.length > 1 && li > 0 && r.next() < 0.1 ? null : Math.round((productBySku(l.sku).cost * v.price * (0.97 + r.next() * 0.07)) / 500) * 500)),
        reference: `QT-${v.code.slice(2)}-${r.int(1000, 9999)}`,
      };
      return q;
    }).filter((q) => q.at <= now - HOUR);
    for (const q of pr.quotes) numbered.push({ kind: 'rfq', t: q.at, set: (n) => { q.number = n; } });
    if (p.stop === 'quoting' || pr.quotes.length < nQuotes || !pr.quotes.length) return pr;
    const scored = pr.quotes.filter((q) => q.prices.every((x) => x != null)).map((q) => ({ q, total: pr.lines.reduce((s, l, li) => s + l.quantity * q.prices[li]!, 0) })).sort((a, b) => a.total - b.total);
    if (!scored.length) return pr;
    let win = scored[0]!; let reason = 'Harga total termurah dengan penawaran lengkap';
    const alt = scored.find((s) => s.q.vendor.onTime > win.q.vendor.onTime + 0.2 && s.total <= win.total * 1.03);
    if (alt) { win = alt; reason = 'Harga bersaing dan rekam jejak pengiriman paling baik'; }
    const tSelect = Math.max(...pr.quotes.map((q) => q.at)) + H(4, 24); if (tSelect > now) return pr;
    for (const q of pr.quotes) q.status = q.id === win.q.id ? 'selected' : 'lost';
    pr.selectionReason = reason; pr.selectedAt = tSelect;
    if (p.stop === 'selected') return pr;
    const tPo = tSelect + H(1, 18); if (tPo > now) return pr;
    pr.status = 'ordered';
    pr.order = runOrder({ creator: r.pick(['maya', 'fajar', 'nanda']), vendor: win.q.vendor, wh: p.wh, t: tPo, request: pr, quotation: win.q, lead: win.q.lead, stop: p.stop, pace: p.pace,
      lines: pr.lines.map((l, li) => ({ sku: l.sku, quantity: l.quantity, unitPrice: win.q.prices[li]! })) });
    return pr;
  }

  // Project material requests: one PR per project, holding the project's needs created before it.
  const projectPrs: { t: number; p: Project; needs: MaterialNeed[] }[] = [];
  for (const p of projects) {
    if (!p.needs.length) continue;
    const t = Math.max(...p.needs.map((n) => n.createdAt)) + r.int(1, 3) * DAY;
    projectPrs.push({ t: workTime(t, r), p, needs: [...p.needs] });
  }
  // Keep two projects' needs open (not yet requested) so "Ambil dari Projects" has something to show.
  const openKeep = projectPrs.sort((a, b) => b.t - a.t).slice(0, 2);
  const prPlan = projectPrs.filter((x) => !openKeep.includes(x)).sort((a, b) => a.t - b.t);
  // Stock replenishment requests from the warehouse and internal needs, spread over the history.
  const REPLENISH: [string, string][] = [
    ['Gudang & Logistik', 'Stok gudang di bawah minimum'], ['Gudang & Logistik', 'Persiapan stok proyek kuartal depan'], ['Proyek & Instalasi', 'Stok material instalasi tim teknisi'],
    ['Penjualan', 'Unit demo untuk presentasi pelanggan'], ['SDM & Umum', 'Laptop karyawan baru'], ['Keuangan', 'Penggantian perangkat kantor yang rusak'],
  ];
  const replenishCount = 50 - prPlan.length;
  const histEnd = today0 - 9 * DAY;
  type Spec = { t: number; kind: 'project'; x: (typeof prPlan)[number] } | { t: number; kind: 'stock'; i: number };
  const specs: Spec[] = [...prPlan.map((x) => ({ t: x.t, kind: 'project' as const, x }))];
  const showcase = 9; // the last replenishment requests become the live cases near today
  for (let i = 0; i < replenishCount - showcase; i++) specs.push({ t: workTime(t0 + 6 * DAY + ((histEnd - t0 - 6 * DAY) * i) / Math.max(1, replenishCount - showcase), r), kind: 'stock', i });
  specs.sort((a, b) => a.t - b.t);
  const stockLines = (cat: CatKey, n: number) => r.shuffle(PRODUCTS.filter((p) => p.cat === cat)).slice(0, n).map((p) => ({ sku: p.sku, quantity: Math.max(1, Math.round(p.min * r.int(2, 4))) }));
  for (const s of specs) {
    if (s.kind === 'project') {
      const pj = s.x.p;
      const tooRecent = s.t > now - 2 * DAY;
      // Running projects: the latest material orders are still on their way from the vendor.
      const inFlight = (pj.status === 'active' || pj.status === 'on_hold') && s.t > now - 40 * DAY;
      const stop: Stop = tooRecent ? 'submitted' : inFlight ? 'late' : r.next() < 0.06 ? 'rejected' : 'full';
      const qty = new Map<string, number>();
      for (const n of s.x.needs) qty.set(n.sku, (qty.get(n.sku) ?? 0) + n.quantity);
      runRequest({ t: Math.min(s.t, now - 6 * HOUR), creator: person(pj.manager).apps.procurement ? pj.manager : 'hendra', stop, dept: pj.code, wh: pj.deal ? whOf(pj.deal.company) : 'jkt',
        reason: `Kebutuhan material proyek ${pj.code} – ${pj.name}`.slice(0, 1000), project: pj, needs: s.x.needs,
        notes: s.x.needs.map((n) => `- ${n.description}: ${n.quantity} ${n.unit}`).join('\n'), lines: [...qty].map(([sku, quantity]) => ({ sku, quantity })) });
    } else {
      const [dept, reason] = REPLENISH[s.i % REPLENISH.length]!;
      const cat = (['cbl', 'cctv', 'net', 'pc', 'pwr', 'srv', 'cbl', 'net'] as const)[s.i % 8]!;
      const roll = r.next();
      runRequest({ t: s.t, creator: dept === 'Gudang & Logistik' ? 'lestari' : dept === 'Proyek & Instalasi' ? 'hendra' : r.pick(['maya', 'fajar']), stop: roll < 0.05 ? 'rejected' : roll < 0.08 ? 'approved' : 'full',
        dept, reason, wh: s.i % 5 === 3 ? 'sby' : s.i % 7 === 4 ? 'bdg' : 'jkt', lines: stockLines(cat, r.int(1, 3)) });
    }
  }
  // Live cases close to today.
  const ago = (d: number) => workTime(today0 - d * DAY, r);
  const fast = 0.25;
  runRequest({ t: ago(6), creator: 'lestari', stop: 'po_manager', dept: 'Gudang & Logistik', reason: 'Stok server untuk tiga proyek ruang server berikutnya', wh: 'jkt', quotes: 3, pace: fast, lines: [{ sku: 'SRV-DELL-R650', quantity: 2 }, { sku: 'HDD-SAS-2T4', quantity: 8 }] });
  runRequest({ t: ago(4), creator: 'maya', stop: 'quoting', dept: 'Gudang & Logistik', reason: 'Stok access point menipis', wh: 'jkt', quotes: 3, pace: fast, lines: [{ sku: 'NET-AP-U6P', quantity: 16 }, { sku: 'NET-AP-AP22', quantity: 10 }] });
  runRequest({ t: ago(5), creator: 'fajar', stop: 'selected', dept: 'Proyek & Instalasi', reason: 'Kamera cadangan untuk garansi pelanggan', wh: 'jkt', quotes: 2, pace: fast, lines: [{ sku: 'CCTV-IP4-DOME', quantity: 20 }] });
  runRequest({ t: ago(5), creator: 'fajar', stop: 'po_rejected', dept: 'Gudang & Logistik', reason: 'Baterai UPS untuk kontrak perawatan', wh: 'sby', quotes: 2, pace: fast, lines: [{ sku: 'BAT-12V-9', quantity: 40 }] });
  runRequest({ t: ago(2), creator: 'lestari', stop: 'approved', dept: 'Gudang & Logistik', reason: 'Stok kabel UTP untuk bulan depan', wh: 'jkt', lines: [{ sku: 'CBL-UTP-C6', quantity: 20 }] });
  runRequest({ t: now - 26 * HOUR, creator: 'hendra', stop: 'submitted', dept: 'Proyek & Instalasi', reason: 'Peralatan uji jaringan tim teknisi', wh: 'jkt', lines: [{ sku: 'TAB-SAM-S9', quantity: 3 }] });
  runRequest({ t: now - 20 * HOUR, creator: 'maya', stop: 'submitted', dept: 'SDM & Umum', reason: 'Laptop untuk dua karyawan baru tim proyek', wh: 'jkt', lines: [{ sku: 'NB-LEN-T14', quantity: 2 }] });
  runRequest({ t: now - 16 * HOUR, creator: 'nanda', stop: 'draft', dept: 'Gudang & Logistik', reason: 'Konektor dan patch cord stok cabang Bandung', wh: 'bdg', lines: [{ sku: 'CON-RJ45-C6', quantity: 20 }, { sku: 'PATCH-C6-1M', quantity: 20 }] });
  runRequest({ t: ago(3), creator: 'lestari', stop: 'full', dept: 'Gudang & Logistik', reason: 'Stok NVR untuk proyek CCTV berjalan', wh: 'sby', quotes: 2, pace: fast, lines: [{ sku: 'CCTV-NVR-16', quantity: 4 }] });
  // Direct orders (routine, no request) until there are 50 orders: cables and connectors from the regular vendors.
  const direct = VENDORS.filter((v) => v.cats.includes('cbl') && !v.blocked);
  let k = 0;
  const directCount = Math.max(0, 50 - orders.length - 4);
  for (let i = 0; i < directCount; i++) {
    const v = direct[k++ % direct.length]!;
    const t = workTime(t0 + 10 * DAY + ((histEnd - t0 - 10 * DAY) * (i + 0.5)) / Math.max(1, directCount), r);
    const picks = r.shuffle(PRODUCTS.filter((p) => p.cat === 'cbl')).slice(0, r.int(2, 3));
    runOrder({ creator: 'maya', vendor: v, wh: 'jkt', t, request: null, quotation: null, lead: v.lead, stop: 'full', notes: 'Pesanan rutin material kabel',
      lines: picks.map((p) => ({ sku: p.sku, quantity: Math.max(2, Math.round(p.min * 1.5)), unitPrice: Math.round((p.cost * v.price) / 500) * 500 })) });
  }
  // A late PO, a split delivery, an approved PO not yet sent and a cancelled one.
  const vNet = VENDORS.find((v) => v.cats.includes('net') && !v.blocked && v.onTime < 0.75) ?? VENDORS[10]!;
  runOrder({ creator: 'fajar', vendor: vNet, wh: 'sby', t: ago(15), request: null, quotation: null, lead: 6, stop: 'late', notes: 'Mohon konfirmasi jadwal kirim', lines: [{ sku: 'NET-SW-24G', quantity: 4, unitPrice: 6_850_000 }] });
  const vCbl = direct[1]!;
  runOrder({ creator: 'maya', vendor: vCbl, wh: 'jkt', t: ago(12), request: null, quotation: null, lead: 3, stop: 'full', split: true, notes: 'Kirim bertahap sesuai kapasitas armada vendor', lines: [{ sku: 'CBL-UTP-C6', quantity: 30, unitPrice: 2_600_000 }, { sku: 'CON-RJ45-C6', quantity: 30, unitPrice: 182_000 }] });
  runOrder({ creator: 'nanda', vendor: VENDORS.find((v) => v.cats.includes('pwr') && !v.blocked)!, wh: 'bdg', t: ago(1), request: null, quotation: null, lead: 4, stop: 'po_approved', pace: fast, lines: [{ sku: 'UPS-APC-1K5', quantity: 3, unitPrice: 9_150_000 }] });
  const cancelled = runOrder({ creator: 'maya', vendor: VENDORS[37]!, wh: 'jkt', t: ago(70), request: null, quotation: null, lead: 5, stop: 'po_approved', lines: [{ sku: 'UPS-ICA-6K', quantity: 2, unitPrice: 25_800_000 }] });
  if (cancelled.status === 'approved') Object.assign(cancelled, { status: 'cancelled', cancelledAt: ago(66), cancelReason: 'Vendor tidak sanggup mengirim sesuai jadwal; dibeli dari vendor lain' });

  // Numbers per kind and year in creation order.
  const counters = new Map<string, number>();
  const prefix = { pr: 'PR', rfq: 'RFQ', po: 'PO', gr: 'GR' } as const;
  for (const n of [...numbered].sort((a, b) => a.t - b.t)) {
    const year = wibDate(n.t).slice(0, 4); const key = `${n.kind}:${year}`; const next = (counters.get(key) ?? 0) + 1; counters.set(key, next);
    n.set(`${prefix[n.kind]}-${year}-${String(next).padStart(4, '0')}`);
  }
  // Project needs follow their request's orders (as Procurement reports them to Projects).
  for (const pr of requests) {
    if (!pr.needs.length || pr.status === 'rejected') continue;
    const st = pr.order?.status;
    const next: MaterialNeed['status'] = st === 'received' || st === 'closed' ? 'received' : st === 'sent' || st === 'partially_received' ? 'ordered' : 'requested';
    for (const n of pr.needs) n.status = next;
  }

  // ---- inventory: stock documents ---------------------------------------------------------------------------------
  const stock: StockDoc[] = [];
  let sIdx = 0;
  const sdoc = (d: Omit<StockDoc, 'id' | 'number' | 'postedAt' | 'postedBy' | 'rejectionReason' | 'cancel'> & Partial<Pick<StockDoc, 'postedAt' | 'postedBy' | 'rejectionReason' | 'cancel'>>): StockDoc => {
    const doc: StockDoc = { id: pcnId(`stock:${sIdx++}`), number: '', postedAt: null, postedBy: null, rejectionReason: null, cancel: null, ...d };
    stock.push(doc); return doc;
  };
  const staffOf: Record<LocKey, string> = { jkt: 'budi', sby: 'hadi', bdg: 'asep' };
  // Goods receipts from Procurement: posted by the warehouse head; the latest two still wait for approval.
  const recent = [...receipts].sort((a, b) => b.at - a.at).slice(0, 2);
  for (const gr of [...receipts].sort((a, b) => a.at - b.at)) {
    const lines = gr.lines.filter((l) => l.accepted > 0);
    if (!lines.length) continue;
    const waiting = recent.includes(gr);
    const at = gr.at + r.int(10, 40) * MIN;
    gr.stock = sdoc({ type: 'receipt', status: waiting ? 'submitted' : 'posted', wh: gr.order.wh, to: null, at, by: 'lestari', postedBy: waiting ? null : 'lestari', postedAt: waiting ? null : clampPast(at + r.int(30, 180) * MIN),
      reference: [gr.order.number, gr.deliveryNote].join(' / ').slice(0, 80), partner: gr.order.vendor.name, notes: `Prisma Procurement ${gr.number}`, reason: null,
      lines: lines.map((l) => ({ sku: l.sku, quantity: l.accepted, unitCost: gr.order.lines.find((x) => x.id === l.orderLineId)!.unitPrice })), sourceKey: `procurement:${gr.id}` });
  }
  // Goods of won deals: a goods issue from the deal's warehouse; the last two are still waiting in Inventory.
  const won = deals.filter((d) => d.stage === 'won').sort((a, b) => a.closedAt! - b.closedAt!);
  won.forEach((d, i) => {
    const waiting = i >= won.length - 2;
    const at = d.closedAt! + 10 * MIN;
    d.issue = sdoc({ type: 'issue', status: waiting ? (i === won.length - 1 ? 'draft' : 'submitted') : 'posted', wh: d.warehouse!, to: null, at, by: 'lestari',
      postedBy: waiting ? null : 'lestari', postedAt: waiting ? null : clampPast(at + r.int(1, 3) * DAY), reference: `Deal CRM: ${d.title}`.slice(0, 80), partner: d.company.name,
      notes: 'Prisma CRM', reason: null, lines: d.items.map((x) => ({ sku: x.sku, quantity: x.quantity })), sourceKey: `crm:${d.id}` });
  });
  // Adjustments, a stock count and a rejected transfer.
  sdoc({ type: 'adjustment', status: 'posted', wh: 'jkt', to: null, at: ago(64), by: 'lestari', postedBy: 'lestari', postedAt: ago(64) + HOUR, reference: null, partner: null, reason: 'damaged', notes: 'Kamera jatuh saat bongkar muat', lines: [{ sku: 'CCTV-IP4-DOME', quantity: -2 }], sourceKey: null });
  sdoc({ type: 'adjustment', status: 'posted', wh: 'sby', to: null, at: ago(33), by: 'hadi', postedBy: 'lestari', postedAt: ago(33) + 3 * HOUR, reference: null, partner: null, reason: 'lost', notes: 'Tidak ditemukan saat pengecekan rak', lines: [{ sku: 'CON-RJ45-C6', quantity: -1 }], sourceKey: null });
  sdoc({ type: 'count', status: 'posted', wh: 'jkt', to: null, at: ago(18), by: 'lestari', postedBy: 'lestari', postedAt: ago(18) + 2 * HOUR, reference: null, partner: null, reason: null, notes: 'Kategori: Kabel & Aksesoris', lines: PRODUCTS.filter((p) => p.cat === 'cbl').map((p) => ({ sku: p.sku, quantity: 0, counted: -1 })), sourceKey: null });
  sdoc({ type: 'transfer', status: 'rejected', wh: 'jkt', to: 'bdg', at: now - 30 * HOUR, by: 'asep', reference: null, partner: null, reason: null, notes: null, rejectionReason: 'Jumlah melebihi kebutuhan Bandung, mohon dikurangi', lines: [{ sku: 'NET-AP-U6P', quantity: 12 }], sourceKey: null });
  sdoc({ type: 'adjustment', status: 'draft', wh: 'sby', to: null, at: now - 2 * HOUR, by: 'lestari', reference: null, partner: null, reason: 'damaged', notes: 'Menunggu foto bukti dari gudang Surabaya', lines: [{ sku: 'CCTV-IP4-BUL', quantity: -1 }], sourceKey: null });

  // Opening stock and branch replenishment, sized so the ledger never goes negative: simulate the posted documents
  // without opening stock, then open with what each warehouse lacked at its lowest point plus a buffer.
  const order = () => stock.filter((d) => d.postedAt !== null).sort((a, b) => a.postedAt! - b.postedAt!);
  const lowest = new Map<string, number>(); const bal = new Map<string, number>();
  for (const d of order()) {
    for (const l of d.lines) {
      if (d.type === 'count') continue;
      const q = d.type === 'issue' ? -l.quantity : l.quantity;
      const key = `${l.sku}:${d.wh}`; const v = (bal.get(key) ?? 0) + q; bal.set(key, v); lowest.set(key, Math.min(lowest.get(key) ?? 0, v));
    }
  }
  const need = (sku: string, wh: LocKey) => -(lowest.get(`${sku}:${wh}`) ?? 0);
  const buffer = (p: Product, wh: LocKey) => Math.max(1, Math.round(p.min * (wh === 'jkt' ? 2 : 0.6)));
  const openAt = t0 + 9 * HOUR;
  for (const c of CATEGORIES) {
    const items = PRODUCTS.filter((p) => p.cat === c.key);
    const v = VENDORS.find((x) => x.cats[0] === c.key || x.cats.includes(c.key))!;
    sdoc({ type: 'receipt', status: 'posted', wh: 'jkt', to: null, at: openAt, by: 'lestari', postedBy: 'lestari', postedAt: openAt + 30 * MIN + CATEGORIES.indexOf(c) * MIN, reference: `SA-${c.key.toUpperCase()}`,
      partner: v.name, notes: 'Saldo awal stok (migrasi dari sistem lama)', reason: null, sourceKey: null,
      lines: items.map((p) => ({ sku: p.sku, quantity: need(p.sku, 'jkt') + buffer(p, 'jkt') + need(p.sku, 'sby') + buffer(p, 'sby') + need(p.sku, 'bdg') + buffer(p, 'bdg'), unitCost: p.cost })) });
  }
  for (const wh of ['sby', 'bdg'] as const) {
    const at = t0 + DAY + 10 * HOUR;
    sdoc({ type: 'transfer', status: 'posted', wh: 'jkt', to: wh, at, by: 'lestari', postedBy: 'lestari', postedAt: at + 2 * HOUR + (wh === 'bdg' ? MIN : 0), reference: null, partner: null, reason: null,
      notes: `Pengisian awal gudang ${wh === 'sby' ? 'Surabaya' : 'Bandung'}`, sourceKey: null, lines: PRODUCTS.map((p) => ({ sku: p.sku, quantity: need(p.sku, wh) + buffer(p, wh) })) });
  }
  // Stock count: counted = system quantity at the count (two small differences).
  const running = new Map<string, number>();
  for (const d of order()) {
    if (d.type === 'count') {
      d.lines = d.lines.map((l, i) => { const sys = running.get(`${l.sku}:${d.wh}`) ?? 0; const counted = Math.max(0, sys - (i === 1 || i === 4 ? 1 : 0)); return { sku: l.sku, quantity: counted - sys, counted, system: sys }; });
    }
    for (const l of d.lines) {
      const add = (wh: LocKey, q: number) => { const key = `${l.sku}:${wh}`; const v = (running.get(key) ?? 0) + q; if (v < 0) throw new Error(`PCN demo: negative stock ${key} after ${d.type}`); running.set(key, v); };
      if (d.type === 'receipt') add(d.wh, l.quantity);
      else if (d.type === 'issue') add(d.wh, -l.quantity);
      else if (d.type === 'transfer') { add(d.wh, -l.quantity); add(d.to!, l.quantity); }
      else add(d.wh, l.quantity);
    }
  }
  // Numbers in document-date order per type and year.
  const sPrefix: Record<StockType, string> = { receipt: 'IN', issue: 'OUT', transfer: 'TRF', adjustment: 'ADJ', count: 'OPN' };
  const sCount = new Map<string, number>();
  for (const d of [...stock].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))) {
    const year = wibDate(d.at).slice(0, 4); const key = `${d.type}:${year}`; const n = (sCount.get(key) ?? 0) + 1; sCount.set(key, n);
    d.number = `${sPrefix[d.type]}-${year}-${String(n).padStart(4, '0')}`;
  }

  // ---- documents (Prisma Documents): 50, linked from CRM, Procurement and HR -------------------------------------
  const documents: DmsDoc[] = [];
  const docSpecs: Omit<DmsDoc, 'id' | 'number'>[] = [];
  for (const d of won) {
    docSpecs.push({ category: 'KTR', title: `Kontrak ${d.title} – ${d.company.name}`.slice(0, 200), dept: 'jual', owner: d.owner, createdAt: d.closedAt! + 2 * HOUR,
      status: d.closedAt! > now - 3 * DAY ? 'in_review' : 'published', versions: d.idx % 3 === 0 ? 2 : 1, expiresAt: wibDate(d.closedAt! + 365 * DAY), tags: ['kontrak', 'pelanggan', d.kind],
      summary: `Kontrak pekerjaan ${d.title.toLowerCase()} senilai Rp ${d.value.toLocaleString('id-ID')} dengan ${d.company.name}, termasuk garansi 12 bulan.`,
      link: { app: 'crm', entity: 'deal', id: d.id }, linkedAt: d.closedAt! + 3 * HOUR, linkedBy: d.owner });
  }
  const bigOrders = orders.filter((o) => o.sentAt && o.total > 30_000_000).sort((a, b) => b.total - a.total).slice(0, 6);
  for (const o of bigOrders) {
    docSpecs.push({ category: 'KEU', title: `PO ${o.number} bertanda tangan – ${o.vendor.name}`, dept: 'pgd', owner: o.creator, createdAt: o.sentAt! + HOUR,
      status: 'published', versions: 1, expiresAt: null, tags: ['po', 'vendor'], summary: `Salinan PO ${o.number} yang ditandatangani direksi dan dikonfirmasi ${o.vendor.name}.`,
      link: { app: 'procurement', entity: 'order', id: o.id }, linkedAt: o.sentAt! + 2 * HOUR, linkedBy: o.creator });
  }
  const hrDocs = PEOPLE.filter((p) => !p.exit && p.key !== 'owner' && (p.type === 'contract' || p.type === 'probation' || ['lestari', 'hendra'].includes(p.key))).slice(0, 8);
  for (const p of hrDocs) {
    const kind = p.type === 'permanent' ? 'SK Pengangkatan' : p.type === 'probation' ? 'Surat Masa Percobaan' : 'PKWT';
    const created = typeof p.join === 'number' ? today0 - p.join * DAY + 9 * HOUR : Math.max(t0, Date.parse(`${p.join}T02:00:00Z`));
    docSpecs.push({ category: 'KTR', title: `${kind} – ${p.name}`, dept: 'sdm', owner: 'sari', createdAt: clampPast(created), status: 'published', versions: 1,
      expiresAt: p.end !== undefined ? wibDate(today0 + p.end * DAY) : null, tags: ['karyawan', 'kontrak-kerja'], summary: `${kind} untuk ${p.name} (${p.position}).`,
      link: { app: 'hr', entity: 'employee', id: employeeIdOf(p.key) }, linkedAt: clampPast(created + HOUR), linkedBy: 'sari' });
  }
  const FIXED: [DmsDoc['category'], string, DeptKey, string, number, DmsDoc['status'], number, string[], string][] = [
    ['SOP', 'SOP Instalasi CCTV IP', 'prj', 'hendra', 170, 'published', 3, ['sop', 'cctv', 'instalasi'], 'Langkah survei, pemasangan, penarikan kabel, konfigurasi NVR dan uji rekaman.'],
    ['SOP', 'SOP Instalasi Jaringan LAN & Wi-Fi', 'prj', 'hendra', 165, 'published', 2, ['sop', 'jaringan'], 'Standar terminasi kabel, pelabelan, konfigurasi switch dan access point.'],
    ['SOP', 'SOP Penerimaan Barang Gudang', 'gdg', 'lestari', 160, 'published', 2, ['sop', 'gudang'], 'Pemeriksaan surat jalan, QC fisik, pencatatan GR dan penyimpanan.'],
    ['SOP', 'SOP Pengadaan & Seleksi Vendor', 'pgd', 'yudi', 158, 'published', 2, ['sop', 'pengadaan'], 'Alur PR, minimal dua penawaran, persetujuan PO dan evaluasi vendor.'],
    ['SOP', 'SOP K3 Pekerjaan di Ketinggian', 'prj', 'hendra', 120, 'published', 1, ['sop', 'k3'], 'APD wajib, izin kerja, pemeriksaan tangga dan full body harness.'],
    ['SOP', 'SOP Serah Terima Proyek (BAST)', 'prj', 'dian', 90, 'published', 1, ['sop', 'bast'], 'Checklist uji fungsi, dokumentasi as-built, pelatihan dan tanda tangan BAST.'],
    ['SOP', 'SOP Garansi & Layanan Purna Jual', 'jual', 'bambang', 45, 'in_review', 1, ['sop', 'garansi'], 'Penanganan klaim garansi, SLA respons dan penggantian unit.'],
    ['SOP', 'SOP Absensi Teknisi Lapangan', 'sdm', 'sari', 12, 'draft', 1, ['sop', 'absensi'], 'Absen GPS di lokasi pelanggan dan koreksi absensi.'],
    ['KBJ', 'Kebijakan Keamanan Informasi', 'dir', 'ratna', 150, 'published', 2, ['kebijakan', 'iso27001'], 'Klasifikasi data, kontrol akses, kata sandi dan pelaporan insiden.'],
    ['KBJ', 'Kebijakan Cuti & Izin Karyawan', 'sdm', 'sari', 175, 'published', 1, ['kebijakan', 'cuti'], 'Hak cuti tahunan 12 hari, cuti sakit, cuti khusus dan prosedur pengajuan.'],
    ['KBJ', 'Kebijakan Perjalanan Dinas', 'keu', 'yuliana', 140, 'published', 1, ['kebijakan', 'perjalanan-dinas'], 'Uang harian, akomodasi dan pertanggungjawaban biaya perjalanan dinas.'],
    ['KBJ', 'Kebijakan Penggunaan Aset TI', 'dir', 'ratna', 30, 'in_review', 1, ['kebijakan', 'aset'], 'Penggunaan laptop, perangkat lunak berlisensi dan pengembalian aset.'],
    ['LGL', 'NIB & Izin Usaha PT Prisma Centra Nusantara', 'dir', 'ratna', 180, 'published', 1, ['legal', 'izin'], 'Nomor Induk Berusaha dan izin usaha perdagangan & jasa instalasi.'],
    ['LGL', 'Sertifikat ISO 9001:2015', 'dir', 'ratna', 100, 'published', 1, ['legal', 'iso9001'], 'Sertifikat sistem manajemen mutu, berlaku tiga tahun.'],
    ['TPL', 'Template Berita Acara Serah Terima (BAST)', 'prj', 'hana', 130, 'published', 1, ['template', 'bast'], 'Template BAST proyek instalasi.'],
    ['TPL', 'Template Surat Penawaran Harga', 'jual', 'ayu', 110, 'published', 1, ['template', 'penawaran'], 'Template penawaran harga perangkat dan jasa instalasi.'],
  ];
  for (const [category, title, dept, owner, agoDays, status, versions, tags, summary] of FIXED) {
    if (docSpecs.length >= 50) break;
    const created = workTime(today0 - agoDays * DAY, r);
    docSpecs.push({ category, title, dept, owner, createdAt: clampPast(created), status, versions, expiresAt: category === 'LGL' && title.startsWith('Sertifikat') ? wibDate(created + 1095 * DAY) : null, tags, summary, link: null, linkedAt: null, linkedBy: null });
  }
  const dCount = new Map<string, number>();
  [...docSpecs].sort((a, b) => a.createdAt - b.createdAt).forEach((d, i) => {
    const year = wibDate(d.createdAt).slice(0, 4); const key = `${d.category}:${year}`; const n = (dCount.get(key) ?? 0) + 1; dCount.set(key, n);
    documents.push({ ...d, id: pcnId(`dms:${d.category}:${d.title}`), number: `${d.category}-${year}-${String(n).padStart(4, '0')}` });
    void i;
  });

  return { now, today, today0, t0, deals, projects, needs, requests, orders, receipts, stock, documents };
}
