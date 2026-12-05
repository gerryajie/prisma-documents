import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { auditEvents, departments, users } from '@/db/schema';
import { AuthError, authenticate, changePassword, createSession, resolveSession } from '@/modules/auth/service';
import { ForbiddenError, DomainError, NotFoundError } from '@/modules/shared/policy';
import { generateTempPassword, usersRepo } from '@/modules/users/repository';
import { canManageTarget, grantableRoles, userInput } from '@/modules/users/schema';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';
import { seedTenant } from './support/fixtures';

const repo = () => usersRepo(testDb());
const input = (o: Record<string, unknown> = {}) => userInput.parse({ name: 'Andi Saputra', email: ' Andi@Contoh.test ', role: 'staff', ...o });

describe('users rules', () => {
  it('temp passwords are 12 unambiguous chars and differ', () => {
    const a = generateTempPassword(); const b = generateTempPassword();
    expect(a).toMatch(/^[A-HJ-NP-Za-km-z2-9]{12}$/);
    expect(a).not.toBe(b);
  });
  it('only the owner grants admin; nobody manages themselves or the owner; admins do not manage admins', () => {
    const owner = { tenantId: 't', userId: 'o', role: 'owner' as const };
    const admin = { tenantId: 't', userId: 'a', role: 'admin' as const };
    expect(grantableRoles(owner)).toEqual(['admin', 'manager', 'staff']);
    expect(grantableRoles(admin)).toEqual(['manager', 'staff']);
    expect(canManageTarget(owner, { id: 'o', role: 'owner' })).toBe(false);
    expect(canManageTarget(owner, { id: 'x', role: 'admin' })).toBe(true);
    expect(canManageTarget(admin, { id: 'x', role: 'admin' })).toBe(false);
    expect(canManageTarget(admin, { id: 'x', role: 'staff' })).toBe(true);
    expect(canManageTarget(admin, { id: 'o', role: 'owner' })).toBe(false);
    expect(canManageTarget({ ...admin, role: 'manager' }, { id: 'x', role: 'staff' })).toBe(false);
  });
  it('validates input and normalizes email', () => {
    expect(input().email).toBe('andi@contoh.test');
    expect(userInput.safeParse({ name: 'A B', email: 'x@y.test', role: 'owner' }).success).toBe(false);
    expect(input({ departmentId: '' }).departmentId).toBeNull();
    expect(userInput.safeParse({ name: 'A B', email: 'x@y.test', role: 'manager', departmentId: '' }).success).toBe(false); // a manager needs a department
  });
});

describe.skipIf(!hasTestDb)('users management (CRM-FR-002, 003)', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });

  it('creates a user with a one-time temp password that must be changed; never audited in clear', async () => {
    const a = await seedTenant('A');
    const { user, tempPassword } = await repo().create(a.owner, input());
    expect(user).toMatchObject({ email: 'andi@contoh.test', role: 'staff' });

    const login = await authenticate(testDb(), 'andi@contoh.test', tempPassword);
    const { token } = await createSession(testDb(), login.userId, login.tenantId);
    expect((await resolveSession(testDb(), token))?.mustChangePassword).toBe(true);
    await changePassword(testDb(), login.userId, tempPassword, 'password-baru-123', token);
    expect((await resolveSession(testDb(), token))?.mustChangePassword).toBe(false);
    await expect(authenticate(testDb(), 'andi@contoh.test', tempPassword)).rejects.toBeInstanceOf(AuthError);

    const logs = await testDb().select().from(auditEvents).where(eq(auditEvents.tenantId, a.tenant.id));
    expect(JSON.stringify(logs)).not.toContain(tempPassword);
    expect(logs.some((l) => l.action === 'user.create')).toBe(true);
  });

  it('enforces who may create and assign roles; duplicate emails rejected', async () => {
    const a = await seedTenant('A', ['owner', 'admin', 'manager', 'staff']);
    const [, admin, manager, staff] = a.all;
    await expect(repo().create(manager!, input())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo().create(staff!, input())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo().create(admin!, input({ role: 'admin' }))).rejects.toBeInstanceOf(ForbiddenError);
    await repo().create(admin!, input({ role: 'staff' }));
    await expect(repo().create(a.owner, input({ name: 'Lain' }))).rejects.toBeInstanceOf(DomainError); // same email
    await expect(repo().list(staff!)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('changes roles within the rules and is tenant-isolated', async () => {
    const a = await seedTenant('A', ['owner', 'admin', 'manager', 'staff']); const b = await seedTenant('B');
    const [owner, admin, manager, staff] = a.all;
    const [dept] = await testDb().insert(departments).values({ tenantId: a.tenant.id, name: 'Gudang' }).returning();
    await testDb().update(users).set({ departmentId: dept!.id }).where(eq(users.id, staff!.userId));
    await repo().changeRole(admin!, staff!.userId, 'manager');
    await expect(repo().changeRole(admin!, manager!.userId, 'admin')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo().changeRole(admin!, owner!.userId, 'staff')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo().changeRole(admin!, admin!.userId, 'staff')).rejects.toBeInstanceOf(ForbiddenError); // self
    await repo().changeRole(owner!, admin!.userId, 'staff'); // owner may revoke admin
    await expect(repo().changeRole(b.owner, staff!.userId, 'staff')).rejects.toBeInstanceOf(NotFoundError);
    const roles = Object.fromEntries((await repo().list(owner!)).map((u) => [u.id, u.role]));
    expect(roles[staff!.userId]).toBe('manager');
    expect(roles[admin!.userId]).toBe('staff');
    expect((await repo().list(owner!))).toHaveLength(4); // not tenant B's users
  });

  it('deactivation revokes sessions and blocks login; reactivation restores; reset issues a new temp password', async () => {
    const a = await seedTenant('A');
    const { user, tempPassword } = await repo().create(a.owner, input());
    const { token } = await createSession(testDb(), user.id, a.tenant.id);
    await repo().setActive(a.owner, user.id, false);
    expect(await resolveSession(testDb(), token)).toBeNull();
    await expect(authenticate(testDb(), user.email, tempPassword)).rejects.toMatchObject({ code: 'inactive' });
    await expect(repo().resetPassword(a.owner, user.id)).rejects.toBeInstanceOf(DomainError);

    await repo().setActive(a.owner, user.id, true);
    const { tempPassword: second } = await repo().resetPassword(a.owner, user.id);
    expect(second).not.toBe(tempPassword);
    await expect(authenticate(testDb(), user.email, tempPassword)).rejects.toBeInstanceOf(AuthError);
    expect((await authenticate(testDb(), user.email, second)).userId).toBe(user.id);
    const [row] = await testDb().select().from(users).where(eq(users.id, user.id));
    expect(row!.mustChangePassword).toBe(true);
    await expect(repo().setActive(a.owner, a.owner.userId, false)).rejects.toBeInstanceOf(ForbiddenError); // not yourself
  });

  it('departments: set at creation, changed, filtered, audited; managers keep one; other tenants rejected (DMS-FR-003)', async () => {
    const a = await seedTenant('A', ['owner', 'admin', 'manager', 'staff']); const b = await seedTenant('B');
    const [owner, admin, manager, staff] = a.all;
    const [gudang, keu] = await testDb().insert(departments).values([{ tenantId: a.tenant.id, name: 'Gudang' }, { tenantId: a.tenant.id, name: 'Keuangan' }]).returning();
    const [other] = await testDb().insert(departments).values({ tenantId: b.tenant.id, name: 'Gudang' }).returning();

    const { user } = await repo().create(admin!, input({ role: 'manager', departmentId: gudang!.id }));
    await expect(repo().create(admin!, input({ email: 'x@contoh.test', departmentId: other!.id }))).rejects.toBeInstanceOf(NotFoundError);
    await expect(repo().changeDepartment(admin!, user.id, null)).rejects.toBeInstanceOf(DomainError); // manager without department
    await repo().changeDepartment(admin!, user.id, keu!.id);
    await expect(repo().changeDepartment(admin!, staff!.userId, other!.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(repo().changeDepartment(b.owner, staff!.userId, other!.id)).rejects.toBeInstanceOf(NotFoundError); // not their user
    await expect(repo().changeDepartment(manager!, staff!.userId, gudang!.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo().changeRole(admin!, staff!.userId, 'manager')).rejects.toBeInstanceOf(DomainError); // no department yet
    await repo().changeDepartment(admin!, staff!.userId, gudang!.id);
    await repo().changeRole(admin!, staff!.userId, 'manager');

    const inKeu = await repo().list(owner!, { department: keu!.id });
    expect(inKeu.map((u) => [u.id, u.departmentName])).toEqual([[user.id, 'Keuangan']]);
    expect((await repo().list(owner!, { department: 'none' })).map((u) => u.id).sort()).toEqual([owner!.userId, admin!.userId, manager!.userId].sort());

    const logs = await testDb().select().from(auditEvents).where(eq(auditEvents.action, 'user.department_change'));
    expect(logs.map((l) => l.details)).toContainEqual(expect.objectContaining({ from: 'Gudang', to: 'Keuangan' }));
    expect(logs.map((l) => l.details)).toContainEqual(expect.objectContaining({ from: null, to: 'Gudang' }));
    const [created] = await testDb().select().from(auditEvents).where(and(eq(auditEvents.action, 'user.create'), eq(auditEvents.entityId, user.id)));
    expect(created!.details).toMatchObject({ role: 'manager', department: 'Gudang' });
  });
});
