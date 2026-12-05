'use client';

import Link from 'next/link';
import { Bell, CalendarClock, CheckCheck, CircleCheck, CircleX, FilePenLine, MapPinOff, Plane, ReceiptText, type LucideIcon } from 'lucide-react';
import { useTransition } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/overlay';
import { useT } from '@/i18n/client';
import { cn } from '@/lib/utils';
import { markAllReadAction, openNotificationAction } from './actions';
import { describeNotification, type NotificationView } from './labels';

export const NOTIFICATION_ICON: Record<string, { icon: LucideIcon; tone: string }> = {
  leave_submitted: { icon: Plane, tone: 'text-brand-600 dark:text-brand-300' },
  leave_approved: { icon: CircleCheck, tone: 'text-success' },
  leave_rejected: { icon: CircleX, tone: 'text-danger' },
  correction_submitted: { icon: FilePenLine, tone: 'text-cyan-600 dark:text-cyan-300' },
  correction_approved: { icon: CircleCheck, tone: 'text-success' },
  correction_rejected: { icon: CircleX, tone: 'text-danger' },
  attendance_flagged: { icon: MapPinOff, tone: 'text-warning' },
  payslip_ready: { icon: ReceiptText, tone: 'text-brand-600 dark:text-brand-300' },
  contract_ending: { icon: CalendarClock, tone: 'text-ember-600 dark:text-ember-300' },
};

/** Relative time against the server render time, so server and client print the same text. */
export function useRelativeTime(now: number) {
  const t = useT();
  const ago = new Intl.RelativeTimeFormat(t.intl, { numeric: 'auto' });
  return (d: Date) => {
    const min = Math.round((d.getTime() - now) / 60_000);
    return Math.abs(min) < 60 ? ago.format(min, 'minute') : Math.abs(min) < 1440 ? ago.format(Math.round(min / 60), 'hour') : ago.format(Math.round(min / 1440), 'day');
  };
}

/** Header bell (DMS-FR-019): unread count, latest notifications, mark all read. */
export function NotificationBell({ unread, latest, now }: { unread: number; latest: NotificationView[]; now: number }) {
  const t = useT();
  const [pending, start] = useTransition();
  const rel = useRelativeTime(now);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="relative flex size-9 items-center justify-center rounded-md text-muted hover:bg-surface-muted hover:text-foreground"
        aria-label={unread ? t('Notifikasi, {n} belum dibaca', { n: unread }) : t('Notifikasi')} data-testid="notification-bell">
        <Bell className="size-4" />
        {unread > 0 && <span aria-hidden="true" className="tabular absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-gradient-to-br from-ember-400 to-ember-600 px-1 text-[10px] font-semibold leading-4 text-white ring-2 ring-surface">{unread > 99 ? '99+' : unread}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[22rem] max-w-[calc(100vw-1rem)] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2.5">
          <p className="text-sm font-semibold">{t('Notifikasi')}</p>
          {unread > 0 && <button type="button" disabled={pending} onClick={() => start(() => markAllReadAction())} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-primary hover:bg-surface-muted"><CheckCheck className="size-3.5" /> {t('Tandai semua dibaca')}</button>}
        </div>
        {latest.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted">{t('Belum ada notifikasi.')}</p> : latest.map((n) => {
          const { title, detail } = describeNotification(t, n);
          const { icon: Icon, tone } = NOTIFICATION_ICON[n.kind] ?? NOTIFICATION_ICON.leave_submitted!;
          return (
            <DropdownMenuItem key={n.id} onSelect={() => start(() => openNotificationAction(n.id))} data-testid="notification-item"
              className={cn('items-start gap-3 rounded-none px-3 py-2.5', !n.readAt && 'bg-brand-50/60 dark:bg-brand-500/10')}>
              <Icon className={cn('mt-0.5 size-4 shrink-0', tone)} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className={cn('block text-[13px] leading-snug', !n.readAt ? 'font-medium text-foreground' : 'text-foreground/80')}>{title}</span>
                {detail && <span className="mt-0.5 block truncate text-xs text-muted">{detail}</span>}
                <span className="mt-0.5 block text-[11px] text-muted">{rel(new Date(n.createdAt))}</span>
              </span>
              {!n.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-ember-500" aria-label={t('Belum dibaca')} />}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="justify-center text-sm font-medium text-primary"><Link href="/notifications">{t('Lihat semua notifikasi')}</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
