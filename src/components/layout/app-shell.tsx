'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { KeyRound, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, X } from 'lucide-react';
import { useRef, useState, useSyncExternalStore } from 'react';
import { BrandMark } from '@/components/brand/brand-mark';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/overlay';
import { ToastProvider } from '@/components/ui/toast';
import { LocaleSwitcher, useT } from '@/i18n/client';
import { cn } from '@/lib/utils';
import { switchTheme } from '@/lib/theme-switch';
import { NAV, ROLE_LABEL, type Role } from './nav';
import { SIDEBAR_COOKIE } from './sidebar-cookie';

export interface ShellUser { name: string; email: string; role: Role }

/**
 * Calm tints for the icon tiles, one per menu group in order (text stays white on the dark sidebar); the settings
 * group is neutral. Kept low-saturation so the brand navy and the ember active bar stay dominant.
 */
const TONES = [
  'bg-sky-400/15 text-sky-300',
  'bg-emerald-400/15 text-emerald-300',
  'bg-amber-400/15 text-amber-300',
  'bg-violet-400/15 text-violet-300',
  'bg-rose-400/15 text-rose-300',
  'bg-teal-400/15 text-teal-300',
];
const toneOf = (label: string, index: number) => (label === 'Pengaturan' ? 'bg-white/[0.08] text-slate-300' : TONES[index % TONES.length]);

function SidebarNav({ role, badges = {}, collapsed = false, onNavigate }: { role: Role; badges?: Record<string, number>; collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const t = useT();
  // Only the most specific matching entry is active (e.g. /x/approvals must not also light up /x).
  const matches = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const current = NAV.flatMap((g) => g.items).map((i) => i.href).filter(matches).sort((a, b) => b.length - a.length)[0];
  return (
    <nav aria-label={t('Navigasi utama')} className={cn('sidebar-scroll flex-1 overflow-y-auto overflow-x-hidden py-5', collapsed ? 'space-y-3 px-2' : 'space-y-6 px-3')}>
      {NAV.map((group, index) => {
        const items = group.items.filter((i) => !i.roles || i.roles.includes(role));
        if (items.length === 0) return null;
        const tone = toneOf(group.label, index);
        return (
          <div key={group.label}>
            {collapsed
              ? index > 0 && <div className="mx-2 mb-3 border-t border-white/[0.07]" aria-hidden="true" />
              : <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-sidebar-foreground/50">{t(group.label)}</p>}
            <ul className="space-y-0.5">
              {items.map(({ href, label, icon: Icon }) => {
                const active = href === current;
                const count = badges[href] ?? 0;
                return (
                  <li key={href}>
                    <Link href={href} onClick={onNavigate} aria-current={active ? 'page' : undefined} title={collapsed ? t(label) : undefined}
                      className={cn('group relative flex items-center rounded-md text-sm transition-colors', collapsed ? 'justify-center py-1.5' : 'gap-3 px-2.5 py-1.5',
                        active ? 'bg-gradient-to-r from-white/[0.10] to-white/[0.03] font-medium text-white ring-1 ring-inset ring-white/[0.06]' : 'text-sidebar-foreground hover:bg-white/[0.05] hover:text-white')}>
                      {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-gradient-to-b from-ember-400 to-ember-600" aria-hidden="true" />}
                      <span className={cn('relative flex size-7 shrink-0 items-center justify-center rounded-md transition', tone, active ? 'ring-1 ring-inset ring-white/25' : 'opacity-80 group-hover:opacity-100')}>
                        <Icon className="size-4" aria-hidden="true" />
                        {collapsed && count > 0 && <span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-warning ring-2 ring-sidebar" aria-hidden="true" />}
                      </span>
                      {collapsed ? <span className="sr-only">{t(label)}</span> : <span className="truncate">{t(label)}</span>}
                      {count > 0 && (collapsed
                        ? <span className="sr-only"> ({count} {t('menunggu')})</span>
                        : (
                          <span className="tabular ml-auto rounded-full bg-warning px-1.5 py-px text-[11px] font-semibold text-white" data-testid={`badge-${href}`}>
                            {count}<span className="sr-only"> {t('menunggu')}</span>
                          </span>
                        ))}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function SidebarFrame({ role, tenantName, badges, collapsed = false, onNavigate }: { role: Role; tenantName: string; badges?: Record<string, number>; collapsed?: boolean; onNavigate?: () => void }) {
  const t = useT();
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-gradient-to-b from-sidebar to-sidebar-deep">
      <div className="pointer-events-none absolute -left-24 -top-24 size-72 rounded-full bg-cyan-400/10 blur-3xl" aria-hidden="true" />
      <div className={cn('relative flex h-16 items-center border-b border-white/[0.06]', collapsed ? 'justify-center px-2' : 'px-5')}><BrandMark inverted compact={collapsed} /></div>
      <SidebarNav role={role} badges={badges} collapsed={collapsed} onNavigate={onNavigate} />
      {collapsed ? (
        <div className="flex justify-center border-t border-white/5 py-4" title={`${t('Organisasi')}: ${tenantName}`}>
          <span className="flex size-8 items-center justify-center rounded-md bg-white/[0.08] text-[11px] font-semibold text-white">{initials(tenantName)}</span>
        </div>
      ) : (
        <div className="border-t border-white/5 px-5 py-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-sidebar-foreground/50">{t('Organisasi')}</p>
          <p className="mt-1 truncate text-sm font-medium text-white">{tenantName}</p>
        </div>
      )}
    </div>
  );
}

/** Reads the `dark` class on <html> (set before paint by the inline script in the root layout). */
function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

function ThemeToggle() {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  const dark = useSyncExternalStore(subscribeTheme, () => document.documentElement.classList.contains('dark'), () => false);
  const label = dark ? t('Gunakan mode terang') : t('Gunakan mode gelap');
  // The new theme spreads out from the button while the sun and moon rotate into place.
  return (
    <button ref={ref} type="button" onClick={() => switchTheme(!dark, ref.current)} aria-label={label} title={label} aria-pressed={dark} data-testid="theme-toggle"
      className="relative flex size-9 items-center justify-center overflow-hidden rounded-md text-muted hover:bg-surface-muted hover:text-foreground">
      <Sun className={cn('absolute size-4 transition-all duration-500 ease-[cubic-bezier(.34,1.56,.64,1)]', dark ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-0 opacity-0')} aria-hidden="true" />
      <Moon className={cn('absolute size-4 transition-all duration-500 ease-[cubic-bezier(.34,1.56,.64,1)]', dark ? 'rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100')} aria-hidden="true" />
    </button>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
}

export function AppShell({ user, tenantName, logoutAction, initialCollapsed = false, badges = {}, headerExtra, pcnAccountUrl, children }: {
  user: ShellUser; tenantName: string; logoutAction: () => Promise<void>; initialCollapsed?: boolean; badges?: Record<string, number>;
  /** Akun PCN mode: the account portal at PCN replaces "change password" (the password lives there). */
  pcnAccountUrl?: string;
  /** Extra header controls before the language switcher (e.g. the notification bell). */
  headerExtra?: React.ReactNode; children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`;
  };
  const t = useT();
  return (
    <ToastProvider>
      <div className="flex min-h-dvh">
        <aside className={cn('fixed inset-y-0 left-0 z-30 hidden transition-[width] duration-200 lg:block print:hidden', collapsed ? 'w-[4.5rem]' : 'w-64')}><SidebarFrame role={user.role} tenantName={tenantName} badges={badges} collapsed={collapsed} /></aside>

        <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-navy-950/60 lg:hidden" />
            <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 w-72 shadow-raised animate-fade-in lg:hidden">
              <DialogPrimitive.Title className="sr-only">{t('Menu navigasi')}</DialogPrimitive.Title>
              <DialogPrimitive.Description className="sr-only">{t('Navigasi utama Prisma Documents')}</DialogPrimitive.Description>
              <SidebarFrame role={user.role} tenantName={tenantName} badges={badges} onNavigate={() => setMobileOpen(false)} />
              <DialogPrimitive.Close className="absolute right-3 top-4 rounded-md p-1.5 text-sidebar-foreground hover:bg-white/10" aria-label={t('Tutup menu')}><X className="size-4" /></DialogPrimitive.Close>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>

        <div className={cn('flex min-w-0 flex-1 flex-col transition-[padding] duration-200 print:pl-0', collapsed ? 'lg:pl-[4.5rem]' : 'lg:pl-64')}>
          <header className="sticky top-0 z-20 flex h-16 print:hidden items-center gap-3 border-b bg-surface/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-surface/70 sm:px-6">
            <button className="flex size-9 items-center justify-center rounded-md text-muted hover:bg-surface-muted lg:hidden" onClick={() => setMobileOpen(true)} aria-label={t('Buka menu')}><Menu className="size-5" /></button>
            <button className="hidden size-9 items-center justify-center rounded-md text-muted hover:bg-surface-muted hover:text-foreground lg:flex" onClick={toggleCollapsed}
              aria-label={collapsed ? t('Tampilkan menu samping') : t('Ciutkan menu samping')} aria-pressed={collapsed} title={collapsed ? t('Tampilkan menu samping') : t('Ciutkan menu samping')} data-testid="sidebar-toggle">
              {collapsed ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}
            </button>
            <form action="/search" role="search" className="relative max-w-md flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <input name="q" type="search" placeholder={t('Cari dokumen atau folder…')} aria-label={t('Pencarian global')} data-testid="header-search"
                className="h-9 w-full rounded-md border bg-surface-muted/60 pl-9 pr-3 text-sm placeholder:text-muted/80 focus-visible:border-primary focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primary/15" />
            </form>
            <div className="ml-auto flex items-center gap-1">
              {headerExtra}
              <LocaleSwitcher />
              <ThemeToggle />
              <DropdownMenu>
                <DropdownMenuTrigger className="flex items-center gap-2.5 rounded-md py-1 pl-1 pr-2 hover:bg-surface-muted" aria-label={t('Menu pengguna')}>
                  <span className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-brand-600 to-cyan-500 text-xs font-semibold text-white">{initials(user.name)}</span>
                  <span className="hidden text-left leading-tight sm:block">
                    <span className="block text-[13px] font-medium">{user.name}</span>
                    <span className="block text-[11px] text-muted">{t(ROLE_LABEL[user.role])}</span>
                  </span>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuLabel><span className="block font-medium text-foreground">{user.name}</span>{user.email}</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {pcnAccountUrl
                    ? <DropdownMenuItem asChild><a href={pcnAccountUrl}><KeyRound /> {t('Akun PCN')}</a></DropdownMenuItem>
                    : <DropdownMenuItem asChild><Link href="/change-password"><KeyRound /> {t('Ganti password')}</Link></DropdownMenuItem>}
                  <DropdownMenuItem danger onSelect={() => { void logoutAction(); }}><LogOut /> {t('Keluar')}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
        </div>
      </div>
    </ToastProvider>
  );
}
