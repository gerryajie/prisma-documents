import { Building2, ClipboardCheck, Files, FolderTree, Gauge, History, Network, Plug, Sparkles, Tags, Trash2, Users, type LucideIcon } from 'lucide-react';
import { msg } from '@/i18n/translate';

export type Role = 'owner' | 'admin' | 'manager' | 'staff';

export interface NavItem { href: string; label: string; icon: LucideIcon; roles?: Role[] }
export interface NavGroup { label: string; items: NavItem[] }

/** Grows per module (TASKS.md D-series); items appear only once their pages exist. */
export const NAV: NavGroup[] = [
  { label: msg('Ringkasan'), items: [
    { href: '/dashboard', label: msg('Dashboard'), icon: Gauge },
    { href: '/assistant', label: msg('Tanya AI'), icon: Sparkles },
  ] },
  { label: msg('Dokumen'), items: [
    { href: '/folders', label: msg('Folder'), icon: FolderTree },
    { href: '/documents', label: msg('Semua dokumen'), icon: Files },
    { href: '/reviews', label: msg('Tinjauan saya'), icon: ClipboardCheck, roles: ['owner', 'admin', 'manager'] },
    { href: '/trash', label: msg('Tempat sampah'), icon: Trash2 },
  ] },
  { label: msg('Struktur organisasi'), items: [
    { href: '/org/departments', label: msg('Departemen'), icon: Network, roles: ['owner', 'admin'] },
    { href: '/org/categories', label: msg('Kategori dokumen'), icon: Tags, roles: ['owner', 'admin'] },
  ] },
  { label: msg('Pengaturan'), items: [
    { href: '/settings/organization', label: msg('Organisasi'), icon: Building2, roles: ['owner', 'admin'] },
    { href: '/settings/users', label: msg('Pengguna'), icon: Users, roles: ['owner', 'admin'] },
    { href: '/settings/integrations', label: msg('Integrasi'), icon: Plug, roles: ['owner'] },
    { href: '/settings/audit', label: msg('Log audit'), icon: History, roles: ['owner', 'admin'] },
  ] },
];

export const ROLE_LABEL: Record<Role, string> = { owner: msg('peran|Pemilik'), admin: msg('peran|Admin'), manager: msg('Manajer'), staff: msg('Staf') };
