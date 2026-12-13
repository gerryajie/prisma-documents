import { cookies } from 'next/headers';
import { AppShell } from '@/components/layout/app-shell';
import { SIDEBAR_COOKIE } from '@/components/layout/sidebar-cookie';
import { logoutAction } from '@/modules/auth/actions';
import { requireAppSession } from '@/modules/auth/context';
import { pcnLinks, pcnManagedAccount } from '@/modules/auth/sso-config';
import { NotificationBell } from '@/modules/notifications/bell';
import { reviewRepo } from '@/modules/reviews/repository';
import { notificationsRepo } from '@/modules/notifications/repository';
import { lifecycleRepo } from '@/modules/lifecycle/repository';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAppSession();
  const ctx = { tenantId: session.tenantId, userId: session.userId, role: session.role };
  await lifecycleRepo().ensureExpiryReminders(ctx); // DMS-FR-015 reminders 60/30/7 days, created lazily (no scheduler)
  const [bell, pending] = await Promise.all([notificationsRepo().summary(ctx), reviewRepo().pendingCount(ctx)]);
  return (
    <AppShell initialCollapsed={(await cookies()).get(SIDEBAR_COOKIE)?.value === '1'} user={{ name: session.name, email: session.email, role: session.role }} tenantName={session.tenantName} logoutAction={logoutAction} badges={{ '/reviews': pending }}
      pcnAccountUrl={pcnManagedAccount(session) ? pcnLinks()?.portal : undefined}
      headerExtra={<NotificationBell unread={bell.unread} latest={bell.latest} now={bell.now} />}>
      {children}
    </AppShell>
  );
}
