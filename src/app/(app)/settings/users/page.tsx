import { ShieldAlert } from 'lucide-react';
import { ROLE_LABEL } from '@/components/layout/nav';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/display';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { requireTenantContext } from '@/modules/auth/context';
import { getT, pageTitle } from '@/i18n/server';
import type { Translator } from '@/i18n/translate';
import { canManageUsers, type Role } from '@/modules/shared/policy';
import { AddUserButton, UserRowActions } from '@/modules/users/components';
import { usersRepo } from '@/modules/users/repository';
import { canManageTarget, grantableRoles } from '@/modules/users/schema';

export const generateMetadata = pageTitle('Pengguna');

const ROLE_TONE: Record<Role, 'brand' | 'cyan' | 'warning' | 'neutral'> = { owner: 'warning', admin: 'brand', manager: 'cyan', staff: 'neutral' };

function status(t: Translator, u: { isActive: boolean; mustChangePassword: boolean }) {
  if (!u.isActive) return <Badge tone="neutral">{t('Nonaktif')}</Badge>;
  return u.mustChangePassword ? <Badge tone="warning">{t('Menunggu ganti password')}</Badge> : <Badge tone="success">{t('Aktif')}</Badge>;
}

/** CRM-FR-003: owner/admin manage the organization's users. */
export default async function UsersPage() {
  const ctx = await requireTenantContext();
  const t = await getT();
  const dateTime = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  if (!canManageUsers(ctx)) {
    return (
      <>
        <PageHeader title={t('Pengguna')} />
        <Card><EmptyState icon={ShieldAlert} title={t('Akses terbatas')} description={t('Pengelolaan pengguna hanya dapat dilakukan oleh Pemilik dan Admin.')} /></Card>
      </>
    );
  }
  const rows = await usersRepo().list(ctx);
  const roles = grantableRoles(ctx);
  const active = rows.filter((r) => r.isActive).length;

  return (
    <>
      <PageHeader title={t('Pengguna')} description={t('{n} pengguna aktif di organisasi Anda.', { n: active })} actions={<AddUserButton roles={roles} />} />
      <Card>
        <Table>
          <THead><tr><TH>{t('Nama')}</TH><TH>{t('Peran')}</TH><TH className="hidden sm:table-cell">{t('Status')}</TH><TH className="hidden md:table-cell">{t('Login terakhir')}</TH><TH className="w-12"><span className="sr-only">{t('Aksi')}</span></TH></tr></THead>
          <TBody>
            {rows.map((u) => (
              <TR key={u.id} className={u.isActive ? undefined : 'opacity-60'}>
                <TD>
                  <p className="font-medium">{u.name}{u.id === ctx.userId && <span className="ml-1.5 text-xs font-normal text-muted">{t('(Anda)')}</span>}</p>
                  <p className="text-[13px] text-muted">{u.email}</p>
                  <div className="mt-1 sm:hidden">{status(t, u)}</div>
                </TD>
                <TD><Badge tone={ROLE_TONE[u.role]}>{t(ROLE_LABEL[u.role])}</Badge></TD>
                <TD className="hidden sm:table-cell">{status(t, u)}</TD>
                <TD className="hidden whitespace-nowrap text-muted md:table-cell">{u.lastLoginAt ? dateTime.format(u.lastLoginAt) : t('Belum pernah')}</TD>
                <TD className="text-right">
                  {canManageTarget(ctx, u) && <UserRowActions user={{ id: u.id, name: u.name, role: u.role, isActive: u.isActive }} roles={roles} />}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </>
  );
}
