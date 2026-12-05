'use client';

import { Check, FolderInput, MoreHorizontal, ShieldCheck, ShieldOff } from 'lucide-react';
import { useActionState, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { CreateEntityButton, DeleteEntityButton, EditEntityButton, type FieldsRenderer } from '@/components/ui/entity';
import { Field, FormAlert, Input, Select } from '@/components/ui/form';
import { Dialog, DialogContent, DialogTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/overlay';
import { useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import { LEVELS, type Level } from '@/modules/access/policy';
import type { FormState } from '@/modules/shared/form-state';
import { changeGrantLevelAction, createFolderAction, deleteFolderAction, moveFolderAction, removeGrantAction, setGrantAction, updateFolderAction } from './actions';
import { LEVEL_HINT, LEVEL_LABEL } from './schema';

type Option = { id: string; name: string };

function folderFields(departments: Option[] | null): FieldsRenderer {
  return function FolderFields({ errors: e, val }) {
    const t = useT();
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Nama folder')} error={e.name} required className={departments ? undefined : 'sm:col-span-2'}>
          {(p) => <Input {...p} name="name" defaultValue={val('name')} maxLength={120} autoFocus />}
        </Field>
        {departments && (
          <Field label={t('Departemen pemilik')} error={e.departmentId} hint={t('Anggotanya mendapat Kontribusi, manajernya Kelola, termasuk di subfolder.')}>
            {(p) => <Select {...p} name="departmentId" defaultValue={val('departmentId')}>
              <option value="">{t('Tanpa departemen')}</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>}
          </Field>
        )}
      </div>
    );
  };
}

/** New root folder (owner/admin) or subfolder (Kelola on the parent). `departments` = the choices the caller may make. */
export function NewFolderButton({ parentId, departments, label }: { parentId: string | null; departments: Option[]; label: string }) {
  const t = useT();
  return <CreateEntityButton label={label} title={label} action={createFolderAction.bind(null, parentId)} initial={{}} fields={folderFields(departments)} successMessage={t('Folder dibuat')} />;
}

export function EditFolderButton({ id, initial, departments }: { id: string; initial: { name: string; departmentId: string | null }; departments: Option[] | null }) {
  const t = useT();
  return <EditEntityButton title={t('Ubah folder {name}', { name: initial.name })} action={updateFolderAction.bind(null, id)} initial={initial}
    fields={folderFields(departments)} successMessage={t('Folder diperbarui')} />;
}

export function DeleteFolderButton({ id, name }: { id: string; name: string }) {
  const t = useT();
  return <DeleteEntityButton title={t('Hapus folder {name}?', { name })} description={t('Hanya folder kosong yang dapat dihapus: tanpa subfolder dan tanpa dokumen, termasuk di tempat sampah.')}
    action={deleteFolderAction.bind(null, id)} successMessage={t('Folder dihapus')} />;
}

/** Move dialog: destinations are folders the caller manages outside this folder's subtree (root only for owner/admin). */
export function MoveFolderButton({ id, name, destinations, canRoot, currentParentId }: {
  id: string; name: string; destinations: { id: string; label: string }[]; canRoot: boolean; currentParentId: string | null;
}) {
  const t = useT();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, form) => {
    const next = await moveFolderAction(id, prev, form);
    if (next.ok) { setOpen(false); toast({ tone: 'success', title: t('Folder dipindahkan') }); }
    return next;
  }, {});
  const choices = [...(canRoot ? [{ id: '', label: t('(Akar: folder utama)') }] : []), ...destinations];
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><FolderInput /> {t('Pindahkan')}</Button></DialogTrigger>
      <DialogContent title={t('Pindahkan {name}', { name })} description={t('Subfolder ikut dipindah. Akses yang diwariskan mengikuti lokasi baru.')}>
        <form action={action} className="space-y-4" noValidate key={state.values ? JSON.stringify(state.values) : String(open)}>
          <FormAlert message={state.error} />
          <Field label={t('Pindahkan ke')} error={state.fieldErrors?.parentId} required>
            {(p) => <Select {...p} name="parentId" defaultValue={state.values?.parentId ?? (choices.find((c) => c.id !== (currentParentId ?? ''))?.id ?? '')}>
              {choices.map((c) => <option key={c.id || 'root'} value={c.id} disabled={c.id === (currentParentId ?? '')}>{c.label}</option>)}
            </Select>}
          </Field>
          <div className="flex justify-end"><Button type="submit" loading={pending} disabled={choices.every((c) => c.id === (currentParentId ?? ''))}>{t('Pindahkan')}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- access (DMS-FR-012) --------------------------------------------------------------------------------------------
export function AddGrantButton({ folderId, departments, users }: { folderId: string; departments: Option[]; users: Option[] }) {
  const t = useT();
  const fields: FieldsRenderer = function GrantFields({ errors: e, val }) {
    const [level, setLevel] = useState<Level>((val('level') as Level) || 'view');
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Departemen atau pengguna')} error={e.principal} required>
          {(p) => <Select {...p} name="principal" defaultValue={val('principal')}>
            <option value="">{t('Pilih…')}</option>
            {departments.length > 0 && <optgroup label={t('Departemen')}>{departments.map((d) => <option key={d.id} value={`department:${d.id}`}>{d.name}</option>)}</optgroup>}
            <optgroup label={t('Pengguna')}>{users.map((u) => <option key={u.id} value={`user:${u.id}`}>{u.name}</option>)}</optgroup>
          </Select>}
        </Field>
        <Field label={t('Tingkat akses')} error={e.level} required hint={t(LEVEL_HINT[level])}>
          {(p) => <Select {...p} name="level" defaultValue={level} onChange={(ev) => setLevel(ev.target.value as Level)}>
            {LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_LABEL[l])}</option>)}
          </Select>}
        </Field>
      </div>
    );
  };
  return <CreateEntityButton label={t('Beri akses')} title={t('Beri akses ke folder ini')} description={t('Berlaku juga untuk semua subfolder. Peran Staf paling tinggi mendapat Kontribusi.')}
    action={setGrantAction.bind(null, folderId)} initial={{ level: 'view' }} fields={fields} successMessage={t('Akses disimpan')} />;
}

export function GrantRowActions({ folderId, grant }: { folderId: string; grant: { id: string; kind: 'department' | 'user'; principalId: string; name: string; level: Level } }) {
  const t = useT();
  const { toast } = useToast();
  const [busy, start] = useTransition();
  const report = (res: FormState, ok: string) => (res.error ? toast({ tone: 'error', title: t('Gagal'), description: res.error }) : toast({ tone: 'success', title: ok }));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={t('Aksi akses {name}', { name: grant.name })} loading={busy}><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>{t('Tingkat akses')}</DropdownMenuLabel>
        {LEVELS.map((l) => (
          <DropdownMenuItem key={l} disabled={l === grant.level}
            onSelect={() => start(async () => report(await changeGrantLevelAction(folderId, `${grant.kind}:${grant.principalId}`, l), t('Akses {name}: {level}', { name: grant.name, level: t(LEVEL_LABEL[l]) })))}>
            <ShieldCheck /> {t(LEVEL_LABEL[l])}{l === grant.level && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem danger onSelect={() => start(async () => report(await removeGrantAction(folderId, grant.id), t('Akses {name} dicabut', { name: grant.name })))}>
          <ShieldOff /> {t('Cabut akses')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
