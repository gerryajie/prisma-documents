/**
 * Pure builder for the Documents demo dataset (DMS-FR-023): the same FICTIONAL distributor as the CRM, Inventory,
 * Procurement, Projects and HR demos, "PT Nusantara Niaga Distribusi". Names and emails (reserved `.example` TLD) are
 * invented. D0: organisation, team, departments and categories; folders and documents arrive with TASKS D10.
 * No database access here.
 */
import { randomUUID } from 'node:crypto';
import type { auditEvents, categories, departments, tenants, users } from '../src/db/schema';
import { DEFAULT_CATEGORIES } from '../src/modules/org/defaults';

type Row<T extends { $inferInsert: unknown }> = T['$inferInsert'];
type WithId<T extends { $inferInsert: unknown }> = Row<T> & { id: string };
export interface DemoData {
  tenant: WithId<typeof tenants>;
  users: WithId<typeof users>[];
  departments: WithId<typeof departments>[];
  categories: WithId<typeof categories>[];
  audit: Row<typeof auditEvents>[];
}

export const DEMO_TENANT_NAME = 'PT Nusantara Niaga Distribusi';
export const DEMO_DOMAIN = 'nusantaraniaga.example';
export const DEMO_OWNER_EMAIL = `rahmat@${DEMO_DOMAIN}`;
const HOUR = 3_600_000;

/** mulberry32: small seeded PRNG so every run produces the same dataset shape. */
export function prng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!;
  return { next, int, pick };
}

const DEPARTMENTS = [
  { key: 'sdm', name: 'SDM & Umum' }, { key: 'keu', name: 'Keuangan' }, { key: 'jual', name: 'Penjualan' },
  { key: 'gdg', name: 'Gudang & Logistik' }, { key: 'prj', name: 'Proyek & Teknik' },
] as const;
type DeptKey = (typeof DEPARTMENTS)[number]['key'];

// Owner and admin are the same people as in the other demos; Sari administers the document archive.
const TEAM = [
  { key: 'owner', name: 'Rahmat Hidayat', email: DEMO_OWNER_EMAIL, role: 'owner', dept: null },
  { key: 'admin', name: 'Sari Wulandari', email: `sari@${DEMO_DOMAIN}`, role: 'admin', dept: 'sdm' },
  { key: 'hendra', name: 'Hendra Wijaya', email: `hendra@${DEMO_DOMAIN}`, role: 'manager', dept: 'jual' },
  { key: 'lestari', name: 'Dewi Lestari', email: `lestari@${DEMO_DOMAIN}`, role: 'manager', dept: 'gdg' },
  { key: 'agus', name: 'Agus Setiawan', email: `agus@${DEMO_DOMAIN}`, role: 'staff', dept: 'jual' },
  { key: 'rina', name: 'Rina Marlina', email: `rina@${DEMO_DOMAIN}`, role: 'staff', dept: 'gdg' },
] as const satisfies readonly { key: string; name: string; email: string; role: string; dept: DeptKey | null }[];
/** Emails of the fixed demo team (used by the seed to find the previous demo tenant). */
export const DEMO_TEAM_EMAILS = (): string[] => TEAM.map((t) => t.email);

export function buildDemoData(now: Date, passwordHash: string, seed = 20261205, ownerLogin?: { email: string; name: string }): DemoData {
  const r = prng(seed);
  const tenantId = randomUUID();
  const created = new Date(now.getTime() - 180 * 24 * HOUR);
  const deptId = Object.fromEntries(DEPARTMENTS.map((d) => [d.key, randomUUID()])) as Record<DeptKey, string>;
  const users = TEAM.map((u) => ({
    id: randomUUID(), tenantId, email: u.key === 'owner' && ownerLogin ? ownerLogin.email : u.email, name: u.key === 'owner' && ownerLogin ? ownerLogin.name : u.name,
    passwordHash, role: u.role, departmentId: u.dept ? deptId[u.dept] : null, isActive: true, mustChangePassword: false,
    lastLoginAt: new Date(now.getTime() - r.int(1, 72) * HOUR), createdAt: created,
  }));
  return {
    tenant: { id: tenantId, name: DEMO_TENANT_NAME, createdAt: created },
    users,
    departments: DEPARTMENTS.map((d) => ({ id: deptId[d.key], tenantId, name: d.name, createdAt: created })),
    categories: DEFAULT_CATEGORIES.map((c) => ({ id: randomUUID(), tenantId, code: c.code, name: c.name, createdAt: created })),
    audit: [{ tenantId, actorId: users[0]!.id, action: 'tenant.create', entityType: 'tenant', entityId: tenantId, details: { name: DEMO_TENANT_NAME }, createdAt: created }],
  };
}
