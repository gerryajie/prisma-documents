/** A passage an answer cites (DMS-AI-002). */
export type AskSource = { n: number; text: string };
/** One NDJSON line of the "Tanya AI" streaming endpoint (`/api/ai/ask`); `done` carries the cited passages. */
export type AskLine = { t: 'delta'; text: string } | { t: 'done'; sources: AskSource[] } | { t: 'error'; error: string };
export type AskStreamResult = { ok: true; content: string; sources: AskSource[] } | { ok: false; error: string };

/**
 * Posts a "Tanya AI" question to `/api/ai/ask` and reports the answer while it is generated (`onText` gets the text so far).
 * A network failure, an expired session (no NDJSON) or a cut-off stream resolve to `fallbackError`. Rejects only when
 * `signal` aborts.
 */
export async function askStream(body: unknown, onText: (text: string) => void, signal: AbortSignal, fallbackError: string): Promise<AskStreamResult> {
  const failed = { ok: false as const, error: fallbackError };
  let res: Response;
  try {
    res = await fetch('/api/ai/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (err) {
    if (signal.aborted) throw err;
    return failed;
  }
  if (!res.ok || !res.body || !res.headers.get('content-type')?.includes('application/x-ndjson')) return failed;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return failed;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const raw = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!raw) continue;
        const line = JSON.parse(raw) as AskLine;
        if (line.t === 'delta') {
          content += line.text;
          onText(content);
        } else if (line.t === 'error') {
          return { ok: false, error: line.error };
        } else if (line.t === 'done') {
          return content.trim() ? { ok: true, content: content.trim(), sources: line.sources ?? [] } : failed;
        }
      }
    }
  } catch (err) {
    if (signal.aborted) throw err;
    return failed;
  } finally {
    reader.cancel().catch(() => {});
  }
}
