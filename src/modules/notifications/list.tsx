'use client';

import { useTransition } from 'react';
import { useT } from '@/i18n/client';
import { cn } from '@/lib/utils';
import { openNotificationAction } from './actions';
import { NOTIFICATION_ICON } from './bell';
import { describeNotification, type NotificationView } from './labels';

/** Full notification list; each row opens its target and marks it read. */
export function NotificationList({ items }: { items: NotificationView[] }) {
  const t = useT();
  const [pending, start] = useTransition();
  const when = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  return (
    <ul className="divide-y divide-border">
      {items.map((n) => {
        const { title, detail } = describeNotification(t, n);
        const { icon: Icon, tone } = NOTIFICATION_ICON[n.kind] ?? NOTIFICATION_ICON.leave_submitted!;
        return (
          <li key={n.id} data-testid="notification-row">
            <button type="button" disabled={pending} onClick={() => start(() => openNotificationAction(n.id))}
              className={cn('flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-surface-muted/60', !n.readAt && 'bg-brand-50/50 dark:bg-brand-500/10')}>
              <Icon className={cn('mt-0.5 size-4 shrink-0', tone)} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className={cn('block text-sm', !n.readAt && 'font-medium')}>{title}</span>
                {detail && <span className="mt-0.5 block truncate text-[13px] text-muted">{detail}</span>}
              </span>
              <time className="shrink-0 text-[12px] text-muted" dateTime={new Date(n.createdAt).toISOString()}>{when.format(new Date(n.createdAt))}</time>
              {!n.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-ember-500" aria-label={t('Belum dibaca')} />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
