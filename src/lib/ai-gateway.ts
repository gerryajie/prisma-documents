import 'server-only';
import { msg } from '@/i18n/translate';

/*
 * Prisma AI Gateway client (D-005: all AI goes through the Gateway; ADR-0001 tenant context).
 * Server-only: the API key never reaches the browser. Never throws to callers: every failure becomes
 * `{ ok: false, reason }` so the UI can degrade gracefully. Never logs prompts, responses or the key.
 */

export interface AiConfig { url: string; apiKey: string; appId: string }
export type AiFailure = 'not_configured' | 'gateway_not_ready' | 'tenant_unavailable' | 'unauthorized' | 'rate_limited' | 'timeout' | 'unavailable' | 'error';
export type AiResult<T> = { ok: true; value: T } | { ok: false; reason: AiFailure; status?: number };
type Fetch = typeof fetch;

/** Cold Gateway/provider calls were measured at 15–66 s (2026-11-28); warm calls take 1–3 s. Pages set maxDuration = 90. */
export const AI_TIMEOUT_MS = 85_000;

/** Reads the Gateway configuration from server env; null when AI is not configured for this deployment. */
export function aiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig | null {
  const url = env.AI_GATEWAY_URL?.trim(); const apiKey = env.AI_GATEWAY_API_KEY?.trim(); const appId = env.AI_GATEWAY_APP_ID?.trim() || 'document-management';
  if (!url || !apiKey) return null;
  return { url: url.replace(/\/+$/, ''), apiKey, appId };
}

/** Maps a Gateway error response to a failure reason (error body: `{ error: { code, message } }`). */
export function classify(status: number, message: string): AiFailure {
  if (status === 400 && /does not (accept tenant context|use tenants)|tenantId is required/i.test(message)) return 'gateway_not_ready';
  if (status === 404 && /tenant/i.test(message)) return 'tenant_unavailable';
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 429) return 'rate_limited';
  if (status === 504) return 'timeout';
  if (status >= 500) return 'unavailable';
  return 'error';
}

async function call<T>(config: AiConfig, path: string, body: unknown, fetchImpl: Fetch, timeoutMs: number): Promise<AiResult<T> & { message?: string }> {
  try {
    const res = await fetchImpl(`${config.url}/api/v1${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    const json = (await res.json().catch(() => null)) as (T & { error?: { code?: string; message?: string } }) | null;
    if (res.ok && json) return { ok: true, value: json };
    const message = json?.error?.message ?? '';
    return { ok: false, reason: classify(res.status, message), status: res.status, message };
  } catch (err) {
    const name = (err as { name?: string })?.name;
    return { ok: false, reason: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'unavailable' };
  }
}

/** ADR-0001 §5: registers the app tenant in the Gateway. "Already registered" (409) counts as success. */
export async function registerTenant(config: AiConfig, tenant: { id: string; name: string }, fetchImpl: Fetch = fetch): Promise<AiResult<true>> {
  const res = await call<unknown>(config, `/applications/${encodeURIComponent(config.appId)}/tenants`, { externalId: tenant.id, name: tenant.name.slice(0, 200) }, fetchImpl, 15_000);
  if (res.ok || res.status === 409) return { ok: true, value: true };
  return { ok: false, reason: res.reason, status: res.status };
}

export interface ChatReply { content: string; model: { name: string; provider: string }; usedFallback: boolean }

/** One-shot completion in the caller's tenant scope. A new Gateway conversation per request (no cross-request memory). */
export async function chat(config: AiConfig, input: { tenantId: string; userId: string; message: string }, fetchImpl: Fetch = fetch, timeoutMs = AI_TIMEOUT_MS): Promise<AiResult<ChatReply>> {
  const res = await call<ChatReply>(config, '/ai/chat', {
    appId: config.appId, tenantId: input.tenantId, externalUserId: input.userId, message: input.message.slice(0, 32_000),
  }, fetchImpl, timeoutMs);
  if (!res.ok) return { ok: false, reason: res.reason, status: res.status };
  if (typeof res.value.content !== 'string' || !res.value.content.trim()) return { ok: false, reason: 'error' };
  return { ok: true, value: { content: res.value.content.trim(), model: res.value.model, usedFallback: res.value.usedFallback } };
}

/** User-facing message per failure reason (Indonesian source, translated in the action; never includes Gateway internals). */
export const AI_FAILURE_MESSAGE: Record<AiFailure, string> = {
  not_configured: msg('Fitur AI belum dikonfigurasi untuk lingkungan ini.'),
  gateway_not_ready: msg('Integrasi AI untuk aplikasi ini belum diaktifkan di Prisma AI Gateway. Hubungi administrator.'),
  tenant_unavailable: msg('Organisasi Anda belum aktif di Prisma AI Gateway. Coba lagi beberapa saat lagi.'),
  unauthorized: msg('Akses ke Prisma AI Gateway ditolak. Hubungi administrator.'),
  rate_limited: msg('Terlalu banyak permintaan AI. Coba lagi sebentar lagi.'),
  timeout: msg('AI terlalu lama merespons. Coba lagi.'),
  unavailable: msg('Layanan AI sedang tidak tersedia. Coba lagi nanti.'),
  error: msg('AI tidak dapat memproses permintaan ini. Coba lagi.'),
};
