import { z } from 'zod';
import { optionalUuid, type Role, type TenantContext } from '@/modules/shared/policy';
import { msg } from '@/i18n/translate';

/** Roles an owner/admin can hand out. `owner` is never assignable (one owner per organization, set at registration). */
export const ASSIGNABLE_ROLES = ['admin', 'manager', 'staff'] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export const ROLE_DESCRIPTION: Record<Role, string> = {
  owner: msg('Akses penuh ke semua folder dan dokumen, termasuk Rahasia, serta pengaturan organisasi.'),
  admin: msg('Admin dokumen: kelola folder, akses, kategori, dan pengguna; lihat semua dokumen, termasuk Rahasia.'),
  manager: msg('Kepala bagian: kelola folder departemennya, tinjau dan setujui dokumen timnya.'),
  staff: msg('Staf: baca dokumen yang berlaku dan unggah draf ke folder yang diizinkan.'),
};

export const userInput = z.object({
  name: z.string().trim().min(2, msg('Nama minimal 2 karakter.')).max(120),
  email: z.string().trim().toLowerCase().pipe(z.email(msg('Email tidak valid.')).max(200)),
  role: z.enum(ASSIGNABLE_ROLES, msg('Pilih peran.')),
  departmentId: optionalUuid,
}).refine((v) => v.role !== 'manager' || v.departmentId, { path: ['departmentId'], message: msg('Manajer harus punya departemen.') });
export type UserInput = z.infer<typeof userInput>;

export const departmentChangeInput = z.object({ departmentId: optionalUuid });

/** Users list filter: one department, or users without one. */
export const usersListParams = z.object({
  department: z.union([z.literal('none'), z.uuid()]).optional().catch(undefined),
});
export type UsersListParams = z.infer<typeof usersListParams>;

export const roleInput = z.object({ role: z.enum(ASSIGNABLE_ROLES) });

/** Roles the actor may grant: only the owner may grant (or revoke) admin. */
export function grantableRoles(ctx: TenantContext): AssignableRole[] {
  return ctx.role === 'owner' ? [...ASSIGNABLE_ROLES] : ['manager', 'staff'];
}

/** Whether the actor may manage (change role, deactivate, reset) a target user with the given role. */
export function canManageTarget(ctx: TenantContext, target: { id: string; role: Role }): boolean {
  if (ctx.role !== 'owner' && ctx.role !== 'admin') return false;
  if (target.id === ctx.userId || target.role === 'owner') return false;
  return ctx.role === 'owner' || target.role !== 'admin';
}
