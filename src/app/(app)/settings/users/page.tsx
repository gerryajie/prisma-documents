import { ExternalLink, ShieldAlert } from 'lucide-react';
import { ROLE_LABEL } from '@/components/layout/nav';
import { buttonVariants } from '@/components/ui/button';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/display';
import { Select } from '@/components/ui/form';
import { ListToolbar } from '@/components/ui/page-parts';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { requireTenantContext } from '@/modules/auth/context';
import { authMode, pcnLinks } from '@/modules/auth/sso-config';
import { getT, pageTitle } from '@/i18n/server';
import type { Translator } from '@/i18n/translate';
import { canManageUsers, type Role } from '@/modules/shared/policy';
import { AddUserButton, UserRowActions } from '@/modules/users/components';
import { usersRepo } from '@/modules/users/repository';
import { canManageTarget, grantableRoles, usersListParams } from '@/modules/users/schema';

export const generateMetadata = pageTitle('Pengguna');

const ROLE_TONE: Record<Role, 'brand' | 'cyan' | 'warning' | 'neutral'> = { owner: 'warning', admin: 'brand', manager: 'cyan', staff: 'neutral' };

function status(t: Translator, u: { isActive: boolean; mustChangePassword: boolean }) {
  if (!u.isActive) return <Badge tone="neutral">{t('Nonaktif')}</Badge>;
  return u.mustChangePassword ? <Badge tone="warning">{t('Menunggu ganti password')}</Badge> : <Badge tone="success">{t('Aktif')}</Badge>;
}

/** DMS-FR-003: owner/admin manage the organization's users, their roles and departments. */
export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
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
  const params = usersListParams.parse(await searchParams);
  const [rows, departments, all] = await Promise.all([usersRepo().list(ctx, params), usersRepo().departmentOptions(ctx), params.department ? usersRepo().list(ctx) : null]);
  const roles = grantableRoles(ctx);
  const active = (all ?? rows).filter((r) => r.isActive).length;
  const sso = authMode() === 'sso';
  const pcn = sso ? pcnLinks() : null;

  return (
    <>
      {/* Akun HebatAI: people are added (and their passwords managed) at HebatAI by the organisation's owner; they appear here
          on their first sign-in. Roles, departments and deactivation stay this app's decisions. */}
      <PageHeader title={t('Pengguna')}
        description={sso ? `${t('{n} pengguna aktif di organisasi Anda.', { n: active })} ${t('Pengguna baru ditambahkan oleh pemilik organisasi di Akun HebatAI dan muncul di sini setelah masuk pertama kali.')}` : t('{n} pengguna aktif di organisasi Anda.', { n: active })}
        actions={sso
          ? (pcn && <a href={`${pcn.portal}/pengguna`} className={buttonVariants({ variant: 'outline' })}><ExternalLink /> {t('Kelola di Akun HebatAI')}</a>)
          : <AddUserButton roles={roles} departments={departments} />} />
      <Card>
        {departments.length > 0 && (
          <ListToolbar basePath="/settings/users" placeholder="" filtered={Boolean(params.department)} hideSearch>
            <Select name="department" defaultValue={params.department ?? ''} aria-label={t('Departemen')} className="sm:w-56">
              <option value="">{t('Semua departemen')}</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="none">{t('Tanpa departemen')}</option>
            </Select>
          </ListToolbar>
        )}
        <Table>
          <THead><tr><TH>{t('Nama')}</TH><TH>{t('Peran')}</TH><TH className="hidden lg:table-cell">{t('Departemen')}</TH><TH className="hidden sm:table-cell">{t('Status')}</TH><TH className="hidden md:table-cell">{t('Login terakhir')}</TH><TH className="w-12"><span className="sr-only">{t('Aksi')}</span></TH></tr></THead>
          <TBody>
            {rows.map((u) => (
              <TR key={u.id} className={u.isActive ? undefined : 'opacity-60'}>
                <TD>
                  <p className="font-medium">{u.name}{u.id === ctx.userId && <span className="ml-1.5 text-xs font-normal text-muted">{t('(Anda)')}</span>}{u.pcnAccountId && authMode() !== 'local' && <span className="ml-1.5 text-xs font-normal text-muted" data-testid="pcn-linked">· {t('Akun HebatAI')}</span>}</p>
                  <p className="text-[13px] text-muted">{u.email}</p>
                  <p className="text-[13px] text-muted lg:hidden">{u.departmentName ?? t('Tanpa departemen')}</p>
                  <div className="mt-1 sm:hidden">{status(t, u)}</div>
                </TD>
                <TD><Badge tone={ROLE_TONE[u.role]}>{t(ROLE_LABEL[u.role])}</Badge></TD>
                <TD className="hidden lg:table-cell" data-testid="user-department">{u.departmentName ?? <span className="text-muted">—</span>}</TD>
                <TD className="hidden sm:table-cell">{status(t, u)}</TD>
                <TD className="hidden whitespace-nowrap text-muted md:table-cell">{u.lastLoginAt ? dateTime.format(u.lastLoginAt) : t('Belum pernah')}</TD>
                <TD className="text-right">
                  {canManageTarget(ctx, u) && <UserRowActions user={{ id: u.id, name: u.name, role: u.role, isActive: u.isActive, departmentId: u.departmentId }} roles={roles} departments={departments} canResetPassword={!sso && !(u.pcnAccountId && authMode() === 'hybrid')} />}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </>
  );
}
