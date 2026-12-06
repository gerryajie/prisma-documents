import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@/i18n/translate';
import { AiStreamError, chatStream, classifyStreamError, type AiConfig } from '@/lib/ai-gateway';
import { askStream } from '@/modules/ai/stream-client';
import { askErrorResponse, askResponse, sameOrigin } from '@/modules/ai/stream-response';

const CONFIG: AiConfig = { url: 'https://gw.example', apiKey: 'test-key', appId: 'app-x' };
const INPUT = { tenantId: 't-1', userId: 'u-1', message: 'hai' };
const sse = (...events: [string, unknown][]) => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');

/** A response whose body arrives in small chunks, so parsers must handle events and characters split across reads. */
function chunked(text: string, { size = 7, status = 200, type = 'text/event-stream' } = {}) {
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size));
      c.close();
    },
  });
  return new Response(body, { status, headers: { 'content-type': type } });
}
const respond = (fn: () => Response | Promise<Response>) => (async () => fn()) as unknown as typeof fetch;
async function collect(res: Awaited<ReturnType<typeof chatStream>>) {
  if (!res.ok) throw new Error(`expected ok, got ${res.reason}`);
  let text = '';
  for await (const part of res.value) text += part;
  return text;
}

describe('Gateway streaming client', () => {
  it('posts to /ai/chat/stream with key, app and tenant context, and yields the deltas', async () => {
    let call: { url: string; init: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      call = { url, init };
      return chunked(sse(['meta', { conversationId: 'c' }], ['delta', { text: 'Halo ' }], ['delta', { text: 'dunia — 你好' }], ['done', { messageId: 'm' }]));
    }) as unknown as typeof fetch;
    expect(await collect(await chatStream(CONFIG, INPUT, fetchImpl))).toBe('Halo dunia — 你好');
    expect(call!.url).toBe('https://gw.example/api/v1/ai/chat/stream');
    expect((call!.init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
    expect(JSON.parse(String(call!.init.body))).toEqual({ appId: 'app-x', tenantId: 't-1', externalUserId: 'u-1', message: 'hai' });
  });

  it('returns failures before the answer as reasons, and throws AiStreamError for failures during it', async () => {
    const gwError = (status: number, message: string) => respond(() => new Response(JSON.stringify({ error: { code: 'x', message } }), { status }));
    expect(await chatStream(CONFIG, INPUT, gwError(404, 'Tenant not found'))).toMatchObject({ ok: false, reason: 'tenant_unavailable' });
    expect(await chatStream(CONFIG, INPUT, gwError(429, 'slow down'))).toMatchObject({ ok: false, reason: 'rate_limited' });
    expect(await chatStream(CONFIG, INPUT, respond(() => { throw new TypeError('network'); }))).toMatchObject({ ok: false, reason: 'unavailable' });

    const midway = await chatStream(CONFIG, INPUT, respond(() => chunked(sse(['delta', { text: 'Seb' }], ['error', { code: 'provider_timeout', message: 'x' }]))));
    await expect(collect(midway)).rejects.toMatchObject({ name: 'AiStreamError', reason: 'timeout' });
    const cutOff = await chatStream(CONFIG, INPUT, respond(() => chunked(sse(['delta', { text: 'Seb' }]))));
    await expect(collect(cutOff)).rejects.toMatchObject({ reason: 'unavailable' });
    const empty = await chatStream(CONFIG, INPUT, respond(() => chunked(sse(['done', {}]))));
    await expect(collect(empty)).rejects.toMatchObject({ reason: 'error' });

    expect(classifyStreamError('provider_rate_limited')).toBe('rate_limited');
    expect(classifyStreamError('provider_error')).toBe('unavailable');
  });
});

describe('Tanya AI streaming route', () => {
  const t = createTranslator('id', {});
  const signal = new AbortController().signal;
  const lines = async (res: Response) => {
    expect(res.headers.get('content-type')).toContain('application/x-ndjson');
    return (await res.text()).trim().split('\n').map((l) => JSON.parse(l) as unknown);
  };
  async function* parts(...items: (string | Error)[]) {
    for (const item of items) {
      if (item instanceof Error) throw item;
      yield item;
    }
  }

  it('streams deltas then done; every failure becomes one translated error line', async () => {
    expect(await lines(askResponse(t, signal, async () => ({ ok: true, value: { deltas: parts('Halo', ' dunia'), sources: (c: string) => [{ n: 2, text: `kutipan untuk ${c}` }] } }))))
      .toEqual([{ t: 'delta', text: 'Halo' }, { t: 'delta', text: ' dunia' }, { t: 'done', sources: [{ n: 2, text: 'kutipan untuk Halo dunia' }] }]);
    expect(await lines(askResponse(t, signal, async () => ({ ok: false, reason: 'rate_limited' }))))
      .toEqual([{ t: 'error', error: 'Terlalu banyak permintaan AI. Coba lagi sebentar lagi.' }]);
    expect(await lines(askResponse(t, signal, async () => ({ ok: true, value: { deltas: parts('Sebagian', new AiStreamError('timeout')), sources: () => [] } }))))
      .toEqual([{ t: 'delta', text: 'Sebagian' }, { t: 'error', error: 'AI terlalu lama merespons. Coba lagi.' }]);
    expect(await lines(askResponse(t, signal, async () => { throw new RangeError('app'); }, (err) => (err instanceof RangeError ? 'Ditolak' : null))))
      .toEqual([{ t: 'error', error: 'Ditolak' }]);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await lines(askResponse(t, signal, async () => { throw new Error('rahasia prompt'); })))
      .toEqual([{ t: 'error', error: 'AI tidak dapat memproses permintaan ini. Coba lagi.' }]);
    expect(JSON.stringify(log.mock.calls)).not.toContain('rahasia');
    log.mockRestore();
    expect(await lines(askErrorResponse('Pertanyaan tidak valid'))).toEqual([{ t: 'error', error: 'Pertanyaan tidak valid' }]);
  });

  it('accepts same-origin requests only', () => {
    const req = (headers: Record<string, string>) => new Request('https://app.example/api/ai/ask', { method: 'POST', headers });
    expect(sameOrigin(req({ origin: 'https://app.example', host: 'app.example' }))).toBe(true);
    expect(sameOrigin(req({ origin: 'https://app.example', 'x-forwarded-host': 'app.example', host: 'internal:3000' }))).toBe(true);
    expect(sameOrigin(req({ origin: 'https://evil.example', host: 'app.example' }))).toBe(false);
    expect(sameOrigin(req({ host: 'app.example' }))).toBe(false);
    expect(sameOrigin(req({ origin: 'null', host: 'app.example' }))).toBe(false);
  });
});

describe('Tanya AI browser client', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const ndjson = (text: string) => chunked(text, { size: 5, type: 'application/x-ndjson; charset=utf-8' });
  const ask = (onText: (s: string) => void = () => {}) => askStream({ question: 'q', history: [] }, onText, new AbortController().signal, 'Layanan AI tidak tersedia');

  it('reports the growing answer and resolves with the full text', async () => {
    vi.stubGlobal('fetch', async () => ndjson('{"t":"delta","text":"Halo"}\n{"t":"delta","text":" dunia "}\n{"t":"done","sources":[{"n":1,"text":"Pasal 1"}]}\n'));
    const seen: string[] = [];
    expect(await ask((s) => seen.push(s))).toEqual({ ok: true, content: 'Halo dunia', sources: [{ n: 1, text: 'Pasal 1' }] });
    expect(seen).toEqual(['Halo', 'Halo dunia ']);
  });

  it('shows the server error, or the fallback for cut-off streams, non-NDJSON pages and network failures', async () => {
    vi.stubGlobal('fetch', async () => ndjson('{"t":"delta","text":"Seb"}\n{"t":"error","error":"Kuota AI habis"}\n'));
    expect(await ask()).toEqual({ ok: false, error: 'Kuota AI habis' });
    vi.stubGlobal('fetch', async () => ndjson('{"t":"delta","text":"Seb"}\n'));
    expect(await ask()).toEqual({ ok: false, error: 'Layanan AI tidak tersedia' });
    vi.stubGlobal('fetch', async () => new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } }));
    expect(await ask()).toEqual({ ok: false, error: 'Layanan AI tidak tersedia' });
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
    expect(await ask()).toEqual({ ok: false, error: 'Layanan AI tidak tersedia' });
  });

  it('rejects when aborted (page left), so nothing is shown', async () => {
    const controller = new AbortController();
    vi.stubGlobal('fetch', async () => { controller.abort(); throw new DOMException('aborted', 'AbortError'); });
    await expect(askStream({ question: 'q' }, () => {}, controller.signal, 'x')).rejects.toThrow();
  });
});
