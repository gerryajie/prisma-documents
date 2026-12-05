import 'server-only';
import { aiConfig, registerTenant } from '@/lib/ai-gateway';
import { aiRepo } from '@/modules/ai/repository';

/**
 * Lifecycle hooks towards the Prisma AI Gateway (ADR-0001 §5). Best effort: never throws, so sign-up never fails
 * because of the Gateway (PRS-NFR-019). If registration fails here, it is retried lazily on first AI use.
 */
export async function onTenantCreated(tenant: { id: string; name: string }): Promise<void> {
  const config = aiConfig();
  if (!config) return;
  try {
    const res = await registerTenant(config, tenant);
    if (res.ok) await aiRepo().markRegistered(tenant.id);
  } catch {
    // Swallowed on purpose: lazy registration in runAi() covers this tenant later.
  }
}
