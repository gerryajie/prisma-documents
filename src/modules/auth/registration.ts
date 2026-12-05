import { createHash, timingSafeEqual } from 'node:crypto';
import { getDb, type Database } from '@/db/client';
import { tenants } from '@/db/schema';

/*
 * Who may register a new organisation (PRS-ARC-002 A1). REGISTRATION_MODE:
 *   open   (default when empty) anyone: demo servers
 *   first  only while no organisation exists: single-tenant, the customer creates its owner account once
 *   code   only with REGISTRATION_CODE (closed while no code is configured): multi-tenant sold through sales
 *   closed nobody: organisations are created by the implementation team
 * Unknown values count as closed, so a typo never opens sign-up. Checked by the page and again by the action.
 */
export type RegistrationMode = 'open' | 'first' | 'code' | 'closed';
export interface RegistrationState { open: boolean; needsCode: boolean }

type Env = Record<string, string | undefined>;

export function registrationMode(env: Env = process.env): RegistrationMode {
  const value = (env.REGISTRATION_MODE ?? '').trim().toLowerCase();
  if (value === '' || value === 'open') return 'open';
  if (value === 'first' || value === 'code' || value === 'closed') return value;
  return 'closed';
}

export const registrationCode = (env: Env = process.env) => env.REGISTRATION_CODE?.trim() || null;

/** Constant-time comparison of the submitted code with REGISTRATION_CODE; false when either is missing. */
export function codeMatches(given: string | null | undefined, env: Env = process.env): boolean {
  const expected = registrationCode(env);
  if (!expected || !given?.trim()) return false;
  const digest = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(digest(given.trim()), digest(expected));
}

export async function hasOrganization(db: Pick<Database, 'select'>): Promise<boolean> {
  const [row] = await db.select({ id: tenants.id }).from(tenants).limit(1);
  return Boolean(row);
}

/** What the login and register pages show. The action re-checks everything (the `first` mode under a lock). */
export async function registrationState(db: Pick<Database, 'select'> = getDb(), env: Env = process.env): Promise<RegistrationState> {
  switch (registrationMode(env)) {
    case 'open': return { open: true, needsCode: false };
    case 'code': return { open: registrationCode(env) !== null, needsCode: true };
    case 'first': return { open: !(await hasOrganization(db)), needsCode: false };
    default: return { open: false, needsCode: false };
  }
}
