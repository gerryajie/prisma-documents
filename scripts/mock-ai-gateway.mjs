/**
 * Minimal stand-in for the HebatAI Gateway contract used by HebatAI apps (E2E/local only; never deployed).
 *   node scripts/mock-ai-gateway.mjs [port=3199]
 *   AI_GATEWAY_URL=http://localhost:3199 AI_GATEWAY_API_KEY=mock pnpm start -p 3111
 * Implements POST /api/v1/applications/:appId/tenants and POST /api/v1/ai/chat, and rejects requests that do not
 * carry a bearer key, the app id, a tenantId and an externalUserId (the app must always send tenant context).
 */
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 3199);
const tenants = new Set();
const send = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const fail = (res, status, code, message) => send(res, status, { error: { code, message } });

createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    if (!/^Bearer \S+$/.test(req.headers.authorization ?? '')) return fail(res, 401, 'unauthorized', 'Authentication required');
    let body; try { body = JSON.parse(raw || '{}'); } catch { return fail(res, 400, 'bad_request', 'invalid json'); }
    const reg = req.url.match(/^\/api\/v1\/applications\/([^/]+)\/tenants$/);
    if (req.method === 'POST' && reg) {
      if (!body.externalId || !body.name) return fail(res, 400, 'bad_request', 'invalid body');
      if (tenants.has(body.externalId)) return fail(res, 409, 'conflict', 'Tenant already registered');
      tenants.add(body.externalId);
      return send(res, 201, { id: body.externalId, externalId: body.externalId, name: body.name, status: 'active' });
    }
    if (req.method === 'POST' && req.url === '/api/v1/ai/chat') {
      if (!body.appId || !body.externalUserId || !body.message) return fail(res, 400, 'bad_request', 'invalid body');
      if (!body.tenantId) return fail(res, 400, 'bad_request', 'tenantId is required for this application');
      if (!tenants.has(body.tenantId)) return fail(res, 404, 'not_found', 'Tenant not found');
      const message = String(body.message);
      const reply = (content) => send(res, 200, {
        conversationId: '00000000-0000-4000-8000-000000000001', messageId: '00000000-0000-4000-8000-000000000002', content,
        model: { id: '00000000-0000-4000-8000-000000000003', modelId: 'mock', name: 'Mock Model', provider: 'mock' },
        usedFallback: false, usage: { inputTokens: null, outputTokens: null, estimatedCost: null, latencyMs: 5 }, citations: [],
      });
      // HebatAI Documents metadata proposal (DMS-AI-003): a JSON object with the first listed category.
      if (message.includes('Balas HANYA dengan satu objek JSON')) {
        const file = message.match(/^Nama file: (.*?) · /m)?.[1] ?? 'dokumen';
        const code = message.match(/^Kategori: ([A-Z0-9-]+) = /m)?.[1] ?? null;
        return reply(JSON.stringify({ title: `Mock ${file.replace(/\.[^.]+$/, '')}`, categoryCode: code, tags: ['mock', 'uji'], effectiveDate: null, expiryDate: null,
          description: 'Deskripsi tiruan dari mock gateway.' }));
      }
      // Numbered sections ([§n], HebatAI Documents): cite the first and last one sent so the app can show its sources.
      const cited = [...new Set([...message.matchAll(/^\[§(\d+)\] /gm)].map((m) => m[1]))];
      const refs = cited.length ? ` [${[cited[0], cited.at(-1)].filter((v, i, a) => a.indexOf(v) === i).map((n) => `§${n}`).join(', ')}]` : '';
      const question = String(body.message).match(/<pertanyaan>\n([\s\S]*?)\n<\/pertanyaan>/)?.[1];
      const turns = (String(body.message).match(/^(Pengguna|Asisten): /gm) ?? []).length;
      if (question) {
        return send(res, 200, {
          conversationId: '00000000-0000-4000-8000-000000000001', messageId: '00000000-0000-4000-8000-000000000002',
          content: `[MOCK AI] Pertanyaan: ${question.slice(0, 80)}\n- Riwayat: ${turns} pesan\n- Ini jawaban tiruan untuk pengujian.${refs}`,
          model: { id: '00000000-0000-4000-8000-000000000003', modelId: 'mock', name: 'Mock Model', provider: 'mock' },
          usedFallback: false, usage: { inputTokens: null, outputTokens: null, estimatedCost: null, latencyMs: 5 }, citations: [],
        });
      }
      const task = String(body.message).match(/^Tugas: (.*)$/m)?.[1] ?? '';
      const first = message.match(/<(?:data|dokumen|perbedaan)>\n(.*)$/m)?.[1] ?? '';
      return send(res, 200, {
        conversationId: '00000000-0000-4000-8000-000000000001', messageId: '00000000-0000-4000-8000-000000000002',
        content: `[MOCK AI] ${first}\n- Tugas diterima: ${task.slice(0, 60)}…\n- Ini jawaban tiruan untuk pengujian.${refs}`,
        model: { id: '00000000-0000-4000-8000-000000000003', modelId: 'mock', name: 'Mock Model', provider: 'mock' },
        usedFallback: false, usage: { inputTokens: null, outputTokens: null, estimatedCost: null, latencyMs: 5 }, citations: [],
      });
    }
    return fail(res, 404, 'not_found', 'Route not found');
  });
}).listen(port, () => console.log(`[mock-ai-gateway] listening on :${port}`));
