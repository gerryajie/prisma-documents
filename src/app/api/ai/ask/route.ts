import { getLocale, getT } from '@/i18n/server';
import { requireAppSession } from '@/modules/auth/context';
import { HISTORY_MAX_TURNS, QUESTION_MAX } from '@/modules/ai/prompts';
import { askCatalogStream, askDocumentStream } from '@/modules/ai/service';
import { askBody, askErrorResponse, askResponse, sameOrigin } from '@/modules/ai/stream-response';
import { translateError } from '@/modules/shared/form-state';
import { AppError } from '@/modules/shared/policy';

export const dynamic = 'force-dynamic';
/** AI requests can take longer than the default function timeout (Vercel). */
export const maxDuration = 90;

/**
 * "Tanya AI" with the answer streamed while it is generated: over the catalog the caller may see (DMS-AI-005) or, with
 * `documentId`, about one version's text with its sources (DMS-AI-002). Read-only, nothing stored except the usual audit
 * of a document question. Same-origin POST only; the Gateway key never leaves the server.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const session = await requireAppSession();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const parsed = askBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return askErrorResponse(t('Pertanyaan harus 2–{max} karakter.', { max: QUESTION_MAX }));
  const ctx = { tenantId: session.tenantId, userId: session.userId, role: session.role };
  const { question, documentId, versionId } = parsed.data;
  const history = parsed.data.history.slice(-HISTORY_MAX_TURNS);
  const deps = { locale, signal: request.signal };
  return askResponse(t, request.signal,
    () => (documentId ? askDocumentStream(ctx, documentId, versionId, question, history, deps) : askCatalogStream(ctx, { name: session.name }, question, history, deps)),
    (err) => (err instanceof AppError ? translateError(t, err) : null));
}
