'use server';

import { z } from 'zod';
import { getLocale, getT } from '@/i18n/server';
import { AI_FAILURE_MESSAGE, type AiResult } from '@/lib/ai-gateway';
import { requireAppSession } from '@/modules/auth/context';
import { translateError } from '@/modules/shared/form-state';
import { AppError } from '@/modules/shared/policy';
import { suggestMetadata, summarizeChanges, summarizeDocument, type AiAnswer, type MetadataSuggestion } from './service';

/** The model name is never sent to the browser: the UI always says "Prisma AI Assistant" (D-035). */
export type AiActionResult = { ok: true; content: string; sources: { n: number; text: string }[] } | { ok: false; error: string };

const id = z.uuid();

async function run<T>(fn: (ctx: { tenantId: string; userId: string; role: 'owner' | 'admin' | 'manager' | 'staff' }, locale: Awaited<ReturnType<typeof getLocale>>, name: string) => Promise<AiResult<T>>) {
  const session = await requireAppSession();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  try {
    const res = await fn({ tenantId: session.tenantId, userId: session.userId, role: session.role }, locale, session.name);
    return res.ok ? { ok: true as const, value: res.value } : { ok: false as const, error: t(AI_FAILURE_MESSAGE[res.reason]) };
  } catch (err) {
    if (err instanceof AppError) return { ok: false as const, error: translateError(t, err) };
    throw err;
  }
}
const answer = (r: { ok: true; value: AiAnswer } | { ok: false; error: string }): AiActionResult => (r.ok ? { ok: true, ...r.value } : r);
async function invalid(): Promise<{ ok: false; error: string }> {
  const t = await getT();
  return { ok: false, error: t('Permintaan AI tidak valid.') };
}

/** DMS-AI-001: summary of the version shown (`versionId`, else the version in force). */
export async function summarizeDocumentAction(documentId: string, versionId: string | null): Promise<AiActionResult> {
  if (!id.safeParse(documentId).success || (versionId !== null && !id.safeParse(versionId).success)) return invalid();
  return answer(await run((ctx, locale) => summarizeDocument(ctx, documentId, versionId, { locale })));
}

/** DMS-AI-004: what changed between two versions. */
export async function summarizeChangesAction(documentId: string, aId: string, bId: string): Promise<AiActionResult> {
  if (![documentId, aId, bId].every((x) => id.safeParse(x).success)) return invalid();
  return answer(await run((ctx, locale) => summarizeChanges(ctx, documentId, aId, bId, { locale })));
}

const suggestInput = z.object({ key: z.string().min(1).max(400), fileName: z.string().min(1).max(255), folderId: z.uuid(), confidentiality: z.string().max(20) });
/** DMS-AI-003: metadata proposal for the file just uploaded; the form fills in what the user then accepts or edits. */
export async function suggestMetadataAction(input: z.input<typeof suggestInput>): Promise<{ ok: true; value: MetadataSuggestion } | { ok: false; error: string }> {
  const parsed = suggestInput.safeParse(input);
  if (!parsed.success) return invalid();
  return run((ctx) => suggestMetadata(ctx, parsed.data));
}
