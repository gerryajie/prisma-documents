import 'server-only';
import { z } from 'zod';
import type { Translator } from '@/i18n/translate';
import { AI_FAILURE_MESSAGE, AiStreamError, type AiResult } from '@/lib/ai-gateway';
import { QUESTION_MAX } from './prompts';
import type { AiStreamAnswer } from './service';
import type { AskLine } from './stream-client';

export const askBody = z.object({
  question: z.string().trim().min(2).max(QUESTION_MAX),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(8_000) })).max(50).default([]),
  /** Set for a question about one document version (DMS-AI-002); absent for the catalog (DMS-AI-005). */
  documentId: z.uuid().optional(),
  versionId: z.uuid().nullable().default(null),
});

/** CSRF guard for the streaming route: the browser's Origin must be this app's host (the rule server actions apply). */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const HEADERS = { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' };

/** A single `error` line (e.g. invalid question). */
export const askErrorResponse = (error: string): Response => new Response(`${JSON.stringify({ t: 'error', error } satisfies AskLine)}\n`, { headers: HEADERS });

/**
 * Streams a "Tanya AI" answer as NDJSON lines: `delta`… then `done` with the cited passages, or one `error` with a translated message.
 * `mapError` may translate app errors; anything else is logged by name only (never the prompt or the answer).
 */
export function askResponse(
  t: Translator, signal: AbortSignal, answer: () => Promise<AiResult<AiStreamAnswer>>, mapError?: (err: unknown) => string | null,
): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (line: AskLine) => {
        if (signal.aborted) return;
        try { controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)); } catch { /* client gone */ }
      };
      try {
        const res = await answer();
        if (!res.ok) {
          send({ t: 'error', error: t(AI_FAILURE_MESSAGE[res.reason]) });
        } else {
          let content = '';
          for await (const text of res.value.deltas) {
            content += text;
            send({ t: 'delta', text });
          }
          send({ t: 'done', sources: res.value.sources(content.trim()) });
        }
      } catch (err) {
        if (!signal.aborted) {
          const mapped = mapError?.(err) ?? null;
          if (mapped === null && !(err instanceof AiStreamError)) console.error('[ai] Tanya AI stream failed:', (err as Error)?.name ?? 'unknown');
          send({ t: 'error', error: mapped ?? t(AI_FAILURE_MESSAGE[err instanceof AiStreamError ? err.reason : 'error']) });
        }
      } finally {
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });
  return new Response(body, { headers: HEADERS });
}
