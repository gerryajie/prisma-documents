import { AppShell } from '@/components/layout/app-shell';
import { logoutAction } from '@/modules/auth/actions';
import { requireAppSession } from '@/modules/auth/context';
import { NotificationBell } from '@/modules/notifications/bell';
import { notificationsRepo } from '@/modules/notifications/repository';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAppSession();
  const ctx = { tenantId: session.tenantId, userId: session.userId, role: session.role };
  const bell = await notificationsRepo().summary(ctx);
  return (
    <AppShell user={{ name: session.name, email: session.email, role: session.role }} tenantName={session.tenantName} logoutAction={logoutAction}
      headerExtra={<NotificationBell unread={bell.unread} latest={bell.latest} now={bell.now} />}>
      {children}
    </AppShell>
  );
}
