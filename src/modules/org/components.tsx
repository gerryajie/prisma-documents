'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { CreateEntityButton, DeleteEntityButton, EditEntityButton, type FieldsRenderer } from '@/components/ui/entity';
import { Field, FormAlert, Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import type { FormState } from '@/modules/shared/form-state';
import { deleteCategoryAction, deleteDepartmentAction, saveCategoryAction, saveDepartmentAction, updateSettingsAction } from './actions';

type Initial = Record<string, unknown> & { name: string };

/** Checkbox with a visible label; `checked` comes from the echoed form value or the initial value. */
function Check({ name, label, checked, hint }: { name: string; label: string; checked: boolean; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-0.5 size-4 accent-[var(--primary)]" />
      <span><span className="font-medium">{label}</span>{hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}</span>
    </label>
  );
}
const isOn = (v: string) => v === 'on' || v === 'true';

function RowActions({ title, deleteTitle, deleteDescription, initial, action, remove, fields, saved, deleted }: {
  title: string; deleteTitle: string; deleteDescription: string; initial: Initial; fields: FieldsRenderer; saved: string; deleted: string;
  action: (s: FormState, f: FormData) => Promise<FormState>; remove: () => Promise<FormState>;
}) {
  return (
    <div className="flex justify-end gap-1">
      <EditEntityButton compact title={title} action={action} initial={initial} fields={fields} successMessage={saved} />
      <DeleteEntityButton compact title={deleteTitle} description={deleteDescription} action={remove} successMessage={deleted} />
    </div>
  );
}

// ---- departments ------------------------------------------------------------------------------------------------
const departmentFields: FieldsRenderer = function DepartmentFields({ errors: e, val }) {
  const t = useT();
  return <Field label={t('Nama departemen')} error={e.name} required>{(p) => <Input {...p} name="name" defaultValue={val('name')} autoFocus />}</Field>;
};
export function NewDepartmentButton() {
  const t = useT();
  return <CreateEntityButton label={t('Departemen baru')} title={t('Departemen baru')} action={saveDepartmentAction.bind(null, null)} initial={{}} fields={departmentFields} successMessage={t('Departemen dibuat')} />;
}
export function DepartmentRowActions({ id, initial }: { id: string; initial: Initial }) {
  const t = useT();
  return <RowActions title={t('Ubah departemen {name}', { name: initial.name })} deleteTitle={t('Hapus departemen {name}?', { name: initial.name })}
    deleteDescription={t('Departemen yang masih dipakai pengguna, folder, atau dokumen tidak dapat dihapus.')} initial={initial} fields={departmentFields}
    action={saveDepartmentAction.bind(null, id)} remove={deleteDepartmentAction.bind(null, id)} saved={t('Departemen diperbarui')} deleted={t('Departemen dihapus')} />;
}

// ---- categories -------------------------------------------------------------------------------------------------
const categoryFields: FieldsRenderer = function CategoryFields({ errors: e, val }) {
  const t = useT();
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label={t('Kode')} error={e.code} required hint={t('Awalan nomor dokumen, mis. SOP.')}>
        {(p) => <Input {...p} name="code" defaultValue={val('code')} maxLength={6} className="uppercase" autoFocus />}
      </Field>
      <Field label={t('Nama kategori')} error={e.name} required className="sm:col-span-2">{(p) => <Input {...p} name="name" defaultValue={val('name')} />}</Field>
      <div className="sm:col-span-3"><Check name="isActive" label={t('Kategori aktif')} hint={t('Kategori nonaktif tidak bisa dipilih untuk dokumen baru.')}
        checked={val('isActive') === '' ? true : isOn(val('isActive'))} /></div>
    </div>
  );
};
export function NewCategoryButton() {
  const t = useT();
  return <CreateEntityButton label={t('Kategori baru')} title={t('Kategori baru')} action={saveCategoryAction.bind(null, null)} initial={{ isActive: true }} fields={categoryFields} successMessage={t('Kategori dibuat')} />;
}
export function CategoryRowActions({ id, initial }: { id: string; initial: Initial }) {
  const t = useT();
  return <RowActions title={t('Ubah kategori {name}', { name: initial.name })} deleteTitle={t('Hapus kategori {name}?', { name: initial.name })}
    deleteDescription={t('Kategori yang sudah dipakai dokumen tidak dapat dihapus; nonaktifkan saja.')} initial={initial} fields={categoryFields}
    action={saveCategoryAction.bind(null, id)} remove={deleteCategoryAction.bind(null, id)} saved={t('Kategori diperbarui')} deleted={t('Kategori dihapus')} />;
}

// ---- organisation settings (DMS-FR-026) ---------------------------------------------------------------------------
export function SettingsForm({ initial }: { initial: { maxFileMb: number; storageQuotaMb: number } }) {
  const t = useT();
  const { toast } = useToast();
  const [state, action, pending] = useActionState<FormState, FormData>(updateSettingsAction, {});
  const handled = useRef<FormState | null>(null);
  useEffect(() => { if (state.ok && handled.current !== state) { handled.current = state; toast({ tone: 'success', title: t('Pengaturan disimpan') }); } }, [state, toast, t]);
  const e = state.fieldErrors ?? {};
  const v = (k: keyof typeof initial) => state.values ? (state.values[k] ?? '') : String(initial[k]);
  return (
    <form action={action} className="space-y-6" noValidate key={state.values ? JSON.stringify(state.values) : ''}>
      <FormAlert message={state.error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Ukuran file maksimal (MB)')} error={e.maxFileMb} required hint={t('Berlaku untuk setiap unggahan, 1–100 MB.')}>
          {(p) => <Input {...p} name="maxFileMb" inputMode="numeric" defaultValue={v('maxFileMb')} />}
        </Field>
        <Field label={t('Kuota penyimpanan (MB)')} error={e.storageQuotaMb} required hint={t('Total semua versi dokumen organisasi ini.')}>
          {(p) => <Input {...p} name="storageQuotaMb" inputMode="numeric" defaultValue={v('storageQuotaMb')} />}
        </Field>
      </div>
      <div className="flex justify-end"><Button type="submit" loading={pending}>{t('Simpan pengaturan')}</Button></div>
    </form>
  );
}
