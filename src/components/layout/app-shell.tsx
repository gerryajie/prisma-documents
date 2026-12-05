'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { KeyRound, LogOut, Menu, Moon, Search, Sun, X } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { BrandMark } from '@/components/brand/brand-mark';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/overlay';
import { ToastProvider } from '@/components/ui/toast';
import { LocaleSwitcher, useT } from '@/i18n/client';
import { cn } from '@/lib/utils';
import { NAV, ROLE_LABEL, type Role } from './nav';

export interface ShellUser { name: string; email: string; role: Role }

function SidebarNav({ role, badges, onNavigate }: { role: Role; badges: Record<string, number>; onNavigate?: () => void }) {
  const pathname = usePathname();
  const t = useT();
  // Only the most specific matching entry is active (/timesheet/approvals must not also light up /timesheet).
  const matches = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const current = NAV.flatMap((g) => g.items).map((i) => i.href).filter(matches).sort((a, b) => b.length - a.length)[0];
  return (
    <nav aria-label={t('Navigasi utama')} className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
      {NAV.map((group) => {
        const items = group.items.filter((i) => !i.roles || i.roles.includes(role));
        if (items.length === 0) return null;
        return (
          <div key={group.label}>
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-sidebar-foreground/50">{t(group.label)}</p>
            <ul className="space-y-0.5">
              {items.map(({ href, label, icon: Icon }) => {
                const active = href === current;
                return (
                  <li key={href}>
                    <Link href={href} onClick={onNavigate} aria-current={active ? 'page' : undefined}
                      className={cn('group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                        active ? 'bg-gradient-to-r from-white/[0.10] to-white/[0.03] font-medium text-white ring-1 ring-inset ring-white/[0.06]' : 'text-sidebar-foreground hover:bg-white/[0.05] hover:text-white')}>
                      {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-gradient-to-b from-ember-400 to-ember-600" aria-hidden="true" />}
                      <Icon className={cn('size-4', active ? 'text-cyan-300' : 'text-sidebar-foreground/70 group-hover:text-cyan-300')} aria-hidden="true" />
                      {t(label)}
                      {(badges[href] ?? 0) > 0 && (
                        <span className="tabular ml-auto rounded-full bg-warning px-1.5 py-px text-[11px] font-semibold text-white" data-testid={`badge-${href}`}>
                          {badges[href]}<span className="sr-only"> {t('menunggu')}</span>
                        </span>
                      )}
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

function SidebarFrame({ role, tenantName, badges, onNavigate }: { role: Role; tenantName: string; badges: Record<string, number>; onNavigate?: () => void }) {
  const t = useT();
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-gradient-to-b from-sidebar to-sidebar-deep">
      <div className="pointer-events-none absolute -left-24 -top-24 size-72 rounded-full bg-cyan-400/10 blur-3xl" aria-hidden="true" />
      <div className="relative flex h-16 items-center border-b border-white/[0.06] px-5"><BrandMark inverted /></div>
      <SidebarNav role={role} badges={badges} onNavigate={onNavigate} />
      <div className="border-t border-white/5 px-5 py-4">
        <p className="text-[11px] uppercase tracking-[0.12em] text-sidebar-foreground/50">{t('Organisasi')}</p>
        <p className="mt-1 truncate text-sm font-medium text-white">{tenantName}</p>
      </div>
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
  const dark = useSyncExternalStore(subscribeTheme, () => document.documentElement.classList.contains('dark'), () => false);
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle('dark', next);
    try { localStorage.setItem('theme', next ? 'dark' : 'light'); } catch { /* storage unavailable */ }
  };
  return (
    <button onClick={toggle} className="flex size-9 items-center justify-center rounded-md text-muted hover:bg-surface-muted hover:text-foreground" aria-label={dark ? t('Gunakan mode terang') : t('Gunakan mode gelap')}>
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
}

export function AppShell({ user, tenantName, logoutAction, badges = {}, headerExtra, pcnAccountUrl, children }: {
  user: ShellUser; tenantName: string; logoutAction: () => Promise<void>; badges?: Record<string, number>;
  /** Akun PCN mode: the account portal at PCN replaces "change password" (the password lives there). */
  pcnAccountUrl?: string;
  /** Extra header controls before the language switcher (e.g. the notification bell). */
  headerExtra?: React.ReactNode; children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const t = useT();
  return (
    <ToastProvider>
      <div className="flex min-h-dvh">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block print:hidden"><SidebarFrame role={user.role} tenantName={tenantName} badges={badges} /></aside>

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

        <div className="flex min-w-0 flex-1 flex-col lg:pl-64 print:pl-0">
          <header className="sticky top-0 z-20 flex h-16 print:hidden items-center gap-3 border-b bg-surface/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-surface/70 sm:px-6">
            <button className="flex size-9 items-center justify-center rounded-md text-muted hover:bg-surface-muted lg:hidden" onClick={() => setMobileOpen(true)} aria-label={t('Buka menu')}><Menu className="size-5" /></button>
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
