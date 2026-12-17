import { randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '@/db/client';
import { auditEvents, sessions, tenants, users } from '@/db/schema';
import { provisionTenant } from '@/modules/org/repository';
import { hashPassword, hashToken } from './service';
import { PCN_MEMBER_ROLE, SSO_STATUS_GRACE_MS, SSO_STATUS_INTERVAL_MS, type SsoErrorReason, type SsoSettings } from './sso-config';

/*
 * Akun HebatAI sign-in, the parts that touch this app's database (PRS-ARC-003 §2.2, §2.3, §4). Kept free of the OIDC
 * library so they are tested directly against the local *_test database.
 */

export class SsoError extends Error {
  constructor(public readonly reason: SsoErrorReason) { super(reason); }
}

/** What the verified ID token says about the person. */
export interface PcnIdentity { sub: string; email: string; name: string; tenantId: string; tenantName: string; role: 'owner' | 'member' }

export function identityFromClaims(claims: Record<string, unknown>): PcnIdentity {
  const str = (k: string) => (typeof claims[k] === 'string' ? (claims[k] as string).trim() : '');
  const id: PcnIdentity = {
    sub: str('sub'), email: str('email').toLowerCase(), name: str('name') || str('email'),
    tenantId: str('pcn_tenant_id'), tenantName: str('pcn_tenant_name') || 'Organisasi', role: claims.pcn_role === 'owner' ? 'owner' : 'member',
  };
  if (!id.sub || !id.email || !id.tenantId) throw new SsoError('denied');
  return id;
}

/**
 * First sign-in creates the organisation (with this app's defaults) and the person; later sign-ins find them by
 * their HebatAI ids. The customer's owner becomes owner here, everyone else starts with the lowest role (PCN_MEMBER_ROLE) and the
 * owner sets roles in this app. A local account with the same email in the same HebatAI-linked organisation is linked;
 * the same email in another organisation on this server is refused (one email = one organisation here).
 */
export async function provisionFromPcn(db: Database, who: PcnIdentity, settings: Pick<SsoSettings, 'allowedTenant'>) {
  if (settings.allowedTenant && settings.allowedTenant !== who.tenantId) throw new SsoError('tenant');
  const unusablePassword = await hashPassword(randomBytes(32).toString('hex')); // SSO people never sign in locally
  return db.transaction(async (tx) => {
    // One organisation per HebatAI id even when two people of a new customer sign in at the same moment.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`prisma:sso:${who.tenantId}`}))`);
    let [tenant] = await tx.select().from(tenants).where(eq(tenants.pcnTenantId, who.tenantId)).limit(1);
    let createdTenant = false;
    if (!tenant) {
      [tenant] = await tx.insert(tenants).values({ name: who.tenantName, pcnTenantId: who.tenantId }).returning();
      await provisionTenant(tx, tenant!.id);
      createdTenant = true;
    }
    const tenantId = tenant!.id;

    let [user] = await tx.select().from(users).where(eq(users.pcnAccountId, who.sub)).limit(1);
    if (!user) {
      const [sameEmail] = await tx.select().from(users).where(eq(users.email, who.email)).limit(1);
      if (sameEmail && (sameEmail.tenantId !== tenantId || sameEmail.pcnAccountId)) throw new SsoError('email_taken');
      if (sameEmail) {
        [user] = await tx.update(users).set({ pcnAccountId: who.sub }).where(eq(users.id, sameEmail.id)).returning();
      } else {
        [user] = await tx.insert(users).values({
          tenantId, email: who.email, name: who.name, passwordHash: unusablePassword, role: who.role === 'owner' ? 'owner' : PCN_MEMBER_ROLE, pcnAccountId: who.sub,
        }).returning();
        await tx.insert(auditEvents).values({ tenantId, actorId: user!.id, action: 'user.create', entityType: 'user', entityId: user!.id, details: { name: who.name, role: user!.role, via: 'Akun HebatAI' } });
      }
    }
    if (user!.tenantId !== tenantId) throw new SsoError('email_taken');
    if (!user!.isActive) throw new SsoError('inactive');
    if (createdTenant) await tx.insert(auditEvents).values({ tenantId, actorId: user!.id, action: 'organization.create', entityType: 'tenant', entityId: tenantId, details: { via: 'Akun HebatAI' } });
    // HebatAI is the source of name and email; the role stays this app's decision.
    await tx.update(users).set({ name: who.name, email: who.email, lastLoginAt: new Date(), mustChangePassword: false }).where(eq(users.id, user!.id));
    return { userId: user!.id, tenant: { id: tenantId, name: tenant!.name }, createdTenant };
  });
}

export async function markSsoChecked(db: Database, token: string, at = new Date()) {
  await db.update(sessions).set({ ssoCheckedAt: at }).where(eq(sessions.tokenHash, hashToken(token)));
}

type StatusFetch = (input: string, init: RequestInit) => Promise<Response>;

/**
 * §2.3: at most every 5 minutes the session asks HebatAI whether the person may still use this app. Not allowed → the
 * session ends. HebatAI unreachable → the session continues for up to 30 minutes after the last good answer.
 */
export async function ssoSessionStillValid(
  db: Database, token: string, session: { pcnAccountId: string | null; pcnTenantId: string | null; ssoCheckedAt: Date | null },
  settings: SsoSettings, fetchImpl: StatusFetch = fetch, now = new Date(),
): Promise<boolean> {
  if (!session.pcnAccountId || !session.pcnTenantId) return false; // local accounts cannot use an SSO server
  const last = session.ssoCheckedAt?.getTime() ?? 0;
  if (now.getTime() - last < SSO_STATUS_INTERVAL_MS) return true;
  let active: boolean | null = null;
  try {
    const res = await fetchImpl(`${settings.issuer}/status`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: `Basic ${Buffer.from(`${encodeURIComponent(settings.clientId)}:${encodeURIComponent(settings.clientSecret)}`).toString('base64')}`,
      },
      body: new URLSearchParams({ sub: session.pcnAccountId, tenant: session.pcnTenantId }).toString(),
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) active = Boolean(((await res.json()) as { active?: unknown }).active === true);
  } catch { /* unreachable: decided below */ }
  if (active === true) { await markSsoChecked(db, token, now); return true; }
  if (active === false) { await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token))); return false; }
  return now.getTime() - last < SSO_STATUS_GRACE_MS;
}
