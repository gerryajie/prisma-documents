'use client';

import { Check, Copy, KeyRound, MoreHorizontal, Network, ShieldCheck, UserCheck, UserPlus, UserX } from 'lucide-react';
import { useActionState, useState, useTransition } from 'react';
import { ROLE_LABEL } from '@/components/layout/nav';
import { Button } from '@/components/ui/button';
import { Field, FormAlert, Input, Select } from '@/components/ui/form';
import { Dialog, DialogContent, DialogTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/overlay';
import { useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import type { Role } from '@/modules/shared/policy';
import { changeDepartmentAction, changeRoleAction, createUserAction, resetPasswordAction, setActiveAction, type TempPasswordState } from './actions';
import { ROLE_DESCRIPTION, type AssignableRole } from './schema';

/** One-time display of a temporary password, with copy-to-clipboard. */
export function TempPasswordPanel({ password, email, emailedTo, onClose }: { password: string; email?: string; emailedTo?: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const t = useT();
  const copy = async () => { await navigator.clipboard.writeText(password); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning">
        {emailedTo
          ? t('Password sementara sudah dikirim ke email {email}. Salinan di bawah hanya ditampilkan sekali sebagai cadangan. Pengguna wajib menggantinya saat login pertama.', { email: emailedTo })
          : t('Password ini hanya ditampilkan sekali. Sampaikan secara langsung atau lewat kanal aman. Pengguna wajib menggantinya saat login pertama.')}
      </div>
      {email && <p className="text-sm"><span className="text-muted">{t('Email login:')}</span> <span className="font-medium">{email}</span></p>}
      <div className="flex items-center gap-2">
        <code data-testid="temp-password" className="flex-1 rounded-md border bg-surface-muted px-3 py-2.5 font-mono text-base tracking-wider select-all">{password}</code>
        <Button type="button" variant="outline" onClick={copy} aria-label={t('Salin password')}>{copied ? <Check /> : <Copy />}{copied ? t('Tersalin') : t('Salin')}</Button>
      </div>
      <div className="flex justify-end"><Button type="button" onClick={onClose}>{t('Selesai')}</Button></div>
    </div>
  );
}

export type DepartmentOption = { id: string; name: string };

function AddUserForm({ roles, departments, onCreated }: { roles: AssignableRole[]; departments: DepartmentOption[]; onCreated: (s: TempPasswordState) => void }) {
  const [state, formAction, pending] = useActionState<TempPasswordState, FormData>(async (prev, form) => {
    const next = await createUserAction(prev, form);
    if (next.ok && next.tempPassword) onCreated(next);
    return next;
  }, {});
  const t = useT();
  const e = state.fieldErrors ?? {};
  const v = state.ok ? undefined : state.values;
  const [role, setRole] = useState<Role>((v?.role as Role) ?? 'staff');
  return (
    // Remount with the echoed values after a failed submit: React resets the form after an action, which would put the
    // selects back on their first option while the role hint still shows the previous choice.
    <form action={formAction} className="space-y-4" noValidate key={v ? JSON.stringify(v) : ''}>
      <FormAlert message={state.error} />
      <Field label={t('Nama lengkap')} error={e.name} required>{(p) => <Input {...p} name="name" defaultValue={v?.name} autoFocus />}</Field>
      <Field label={t('Email')} error={e.email} required>{(p) => <Input {...p} name="email" type="email" defaultValue={v?.email} autoComplete="off" />}</Field>
      <Field label={t('Peran')} error={e.role} required hint={t(ROLE_DESCRIPTION[role])}>
        {(p) => <Select {...p} name="role" defaultValue={role} onChange={(ev) => setRole(ev.target.value as Role)}>{roles.map((r) => <option key={r} value={r}>{t(ROLE_LABEL[r])}</option>)}</Select>}
      </Field>
      <Field label={t('Departemen')} error={e.departmentId} required={role === 'manager'} hint={t('Menentukan folder departemen yang bisa diakses dan siapa peninjau dokumennya.')}>
        {(p) => <Select {...p} name="departmentId" defaultValue={v?.departmentId ?? ''}>
          <option value="">{t('Tanpa departemen')}</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>}
      </Field>
      <div className="flex justify-end pt-2"><Button type="submit" loading={pending}><UserPlus /> {t('Tambah pengguna')}</Button></div>
    </form>
  );
}

export function AddUserButton({ roles, departments }: { roles: AssignableRole[]; departments: DepartmentOption[] }) {
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<TempPasswordState | null>(null);
  const change = (o: boolean) => { setOpen(o); if (!o) setCreated(null); };
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild><Button><UserPlus /> {t('Tambah pengguna')}</Button></DialogTrigger>
      <DialogContent title={created ? t('Pengguna ditambahkan') : t('Tambah pengguna')}
        description={created ? undefined : t('Pengguna baru menerima password sementara yang wajib diganti saat login pertama.')}>
        {created?.tempPassword
          ? <TempPasswordPanel password={created.tempPassword} email={created.email} emailedTo={created.emailedTo} onClose={() => change(false)} />
          : <AddUserForm roles={roles} departments={departments} onCreated={setCreated} />}
      </DialogContent>
    </Dialog>
  );
}

type Pending = { kind: 'deactivate' | 'reset' } | { kind: 'password'; password: string; emailedTo?: string | null } | null;

/** Per-user actions: change role, reset password, deactivate/reactivate. Rendered only for users the actor may manage. */
export function UserRowActions({ user, roles, departments, canResetPassword = true }: {
  user: { id: string; name: string; role: Role; isActive: boolean; departmentId: string | null }; roles: AssignableRole[]; departments: DepartmentOption[];
  /** False with Akun HebatAI: passwords are managed at HebatAI. */
  canResetPassword?: boolean;
}) {
  const { toast } = useToast();
  const [busy, start] = useTransition();
  const [dialog, setDialog] = useState<Pending>(null);
  const t = useT();
  const report = (res: { error?: string }, ok: string) => (res.error ? toast({ tone: 'error', title: t('Gagal'), description: res.error }) : toast({ tone: 'success', title: ok }));

  const confirm = () => start(async () => {
    if (dialog?.kind === 'deactivate') {
      report(await setActiveAction(user.id, false), t('{name} dinonaktifkan', { name: user.name })); setDialog(null);
    } else if (dialog?.kind === 'reset') {
      const res = await resetPasswordAction(user.id);
      if (res.tempPassword) setDialog({ kind: 'password', password: res.tempPassword, emailedTo: res.emailedTo });
      else { report(res, ''); setDialog(null); }
    }
  });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t('Aksi untuk {name}', { name: user.name })} loading={busy}><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {user.isActive ? <>
            <DropdownMenuLabel>{t('Ubah peran')}</DropdownMenuLabel>
            {roles.map((r) => (
              <DropdownMenuItem key={r} disabled={r === user.role} onSelect={() => start(async () => report(await changeRoleAction(user.id, r), t('Peran {name}: {role}', { name: user.name, role: t(ROLE_LABEL[r]) })))}>
                <ShieldCheck /> {t(ROLE_LABEL[r])}{r === user.role && <Check className="ml-auto" />}
              </DropdownMenuItem>
            ))}
            {departments.length > 0 && <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t('Pindah departemen')}</DropdownMenuLabel>
              {departments.map((d) => (
                <DropdownMenuItem key={d.id} disabled={d.id === user.departmentId}
                  onSelect={() => start(async () => report(await changeDepartmentAction(user.id, d.id), t('Departemen {name}: {department}', { name: user.name, department: d.name })))}>
                  <Network /> {d.name}{d.id === user.departmentId && <Check className="ml-auto" />}
                </DropdownMenuItem>
              ))}
              {user.departmentId && user.role !== 'manager' && (
                <DropdownMenuItem onSelect={() => start(async () => report(await changeDepartmentAction(user.id, ''), t('{name} tanpa departemen', { name: user.name })))}>
                  <Network /> {t('Tanpa departemen')}
                </DropdownMenuItem>
              )}
            </>}
            <DropdownMenuSeparator />
            {canResetPassword && <DropdownMenuItem onSelect={() => setDialog({ kind: 'reset' })}><KeyRound /> {t('Reset password')}</DropdownMenuItem>}
            <DropdownMenuItem danger onSelect={() => setDialog({ kind: 'deactivate' })}><UserX /> {t('Nonaktifkan')}</DropdownMenuItem>
          </> : (
            <DropdownMenuItem onSelect={() => start(async () => report(await setActiveAction(user.id, true), t('{name} diaktifkan kembali', { name: user.name })))}><UserCheck /> {t('Aktifkan kembali')}</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog !== null} onOpenChange={(o) => { if (!o && !busy) setDialog(null); }}>
        {dialog?.kind === 'password' ? (
          <DialogContent title={t('Password sementara untuk {name}', { name: user.name })}>
            <TempPasswordPanel password={dialog.password} emailedTo={dialog.emailedTo} onClose={() => setDialog(null)} />
          </DialogContent>
        ) : dialog && (
          <DialogContent title={dialog.kind === 'deactivate' ? t('Nonaktifkan {name}?', { name: user.name }) : t('Reset password {name}?', { name: user.name })}
            description={dialog.kind === 'deactivate'
              ? t('Pengguna langsung keluar dari semua sesi dan tidak dapat login. Data miliknya tetap tersimpan dan dapat diaktifkan kembali.')
              : t('Password lama tidak berlaku lagi, semua sesinya diakhiri, dan password sementara baru akan ditampilkan sekali.')}>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>{t('Batal')}</Button>
              <Button variant={dialog.kind === 'deactivate' ? 'danger' : 'primary'} loading={busy} onClick={confirm}>
                {dialog.kind === 'deactivate' ? t('Nonaktifkan') : t('Reset password')}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
