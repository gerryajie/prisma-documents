'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireTenantContext } from '@/modules/auth/context';
import { notificationHref, notificationsRepo } from './repository';

/** Marks the notification read and opens what it points to. */
export async function openNotificationAction(id: string): Promise<void> {
  const ctx = await requireTenantContext();
  const target = await notificationsRepo().open(ctx, id);
  revalidatePath('/', 'layout');
  redirect(target ? notificationHref(target) : '/notifications');
}

export async function markAllReadAction(): Promise<void> {
  const ctx = await requireTenantContext();
  await notificationsRepo().markAllRead(ctx);
  revalidatePath('/', 'layout');
}
