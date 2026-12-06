import 'server-only';
import { ROLE_LABEL } from '@/components/layout/nav';
import type { Database } from '@/db/client';
import type { Locale } from '@/i18n/config';
import { msg } from '@/i18n/translate';
import { aiConfig, chat, chatStream, registerTenant, type AiConfig, type AiResult } from '@/lib/ai-gateway';
import { todayWib } from '@/lib/dates';
import { documentsRepo } from '@/modules/documents/repository';
import { CONFIDENTIALITY_LABEL, METADATA_LABEL, STATUS_LABEL, VERSION_STATUS_LABEL, documentSearchParams } from '@/modules/documents/schema';
import { orgRepo } from '@/modules/org/repository';
import { DomainError, type TenantContext } from '@/modules/shared/policy';
import {
  TEXT_BUDGET, buildCatalogQuestionPrompt, buildChangePrompt, buildDocumentQuestionPrompt, buildSuggestPrompt, buildSummaryPrompt, catalogData, citedSections,
  documentData, parseSuggestion, pickSections, sections, type ChatTurn,
} from './prompts';
import { aiRepo, aiSourcesRepo } from './repository';

export interface AiDeps { config?: AiConfig | null; fetchImpl?: typeof fetch; db?: Database; today?: string; locale?: Locale; signal?: AbortSignal }
export interface AiAnswer { content: string; sources: { n: number; text: string }[] }
export interface Viewer { name: string }
/** A streamed answer: text deltas, then the cited passages of the full text. */
export interface AiStreamAnswer { deltas: AsyncIterable<string>; sources: (content: string) => AiAnswer['sources'] }
const CATALOG_MAX = 160;
const roleName = (ctx: TenantContext) => ROLE_LABEL[ctx.role].split('|').pop()!;
const noText = () => new DomainError(msg('Teks dokumen ini tidak dapat dibaca (misalnya hasil pindaian atau gambar), jadi AI tidak dapat membacanya.'));

/** Registers the tenant in the Gateway once (lazy; also attempted at sign-up). */
async function ensureRegistered(ctx: TenantContext, config: AiConfig, db: Database | undefined, fetchImpl: typeof fetch, force = false): Promise<AiResult<true>> {
  const repo = aiRepo(db);
  const tenant = await repo.tenant(ctx.tenantId);
  if (!tenant) return { ok: false, reason: 'error' };
  if (tenant.aiRegisteredAt && !force) return { ok: true, value: true };
  const res = await registerTenant(config, tenant, fetchImpl);
  if (res.ok) await repo.markRegistered(ctx.tenantId);
  return res;
}

/** Sends one prompt in the caller's tenant scope (lazy registration; one re-register + retry on "Tenant not found"). */
async function send(ctx: TenantContext, prompt: string, deps: AiDeps): Promise<AiResult<string>> {
  const config = deps.config === undefined ? aiConfig() : deps.config;
  if (!config) return { ok: false, reason: 'not_configured' };
  const fetchImpl = deps.fetchImpl ?? fetch;
  const reg = await ensureRegistered(ctx, config, deps.db, fetchImpl);
  if (!reg.ok) return reg;
  let res = await chat(config, { tenantId: ctx.tenantId, userId: ctx.userId, message: prompt }, fetchImpl);
  if (!res.ok && res.reason === 'tenant_unavailable') {
    const again = await ensureRegistered(ctx, config, deps.db, fetchImpl, true);
    if (again.ok) res = await chat(config, { tenantId: ctx.tenantId, userId: ctx.userId, message: prompt }, fetchImpl);
  }
  return res.ok ? { ok: true, value: res.value.content } : res;
}

/** Streaming variant of `send` (same registration and retry rules): the answer arrives as text deltas. */
async function sendStream(ctx: TenantContext, prompt: string, deps: AiDeps): Promise<AiResult<AsyncIterable<string>>> {
  const config = deps.config === undefined ? aiConfig() : deps.config;
  if (!config) return { ok: false, reason: 'not_configured' };
  const fetchImpl = deps.fetchImpl ?? fetch;
  const reg = await ensureRegistered(ctx, config, deps.db, fetchImpl);
  if (!reg.ok) return reg;
  const input = { tenantId: ctx.tenantId, userId: ctx.userId, message: prompt };
  let res = await chatStream(config, input, fetchImpl, { signal: deps.signal });
  if (!res.ok && res.reason === 'tenant_unavailable') {
    const again = await ensureRegistered(ctx, config, deps.db, fetchImpl, true);
    if (again.ok) res = await chatStream(config, input, fetchImpl, { signal: deps.signal });
  }
  return res;
}

/** Refuses early when AI is off, before any document text is read or any audit row is written. */
const enabled = (deps: AiDeps) => (deps.config === undefined ? aiConfig() : deps.config) !== null;

/** Facts and the chosen sections of one document version (Rahasia refused, access checked by the repository). */
async function documentPrompt(ctx: TenantContext, documentId: string, versionId: string | null, question: string | null, deps: AiDeps) {
  const src = await aiSourcesRepo(deps.db).document(ctx, documentId, versionId);
  if (!src.text) throw noText();
  const all = sections(src.text);
  const picked = pickSections(all, question, TEXT_BUDGET);
  const data = documentData({
    number: src.doc.number, title: src.doc.title, category: src.categoryName, status: STATUS_LABEL[src.status], versionNo: src.version.versionNo,
    versionStatus: VERSION_STATUS_LABEL[src.version.status] ?? src.version.status, effectiveDate: src.doc.effectiveDate, expiryDate: src.doc.expiryDate,
    tags: src.tags, description: src.doc.description,
  }, picked, all.length);
  return { src, picked, data };
}

/** DMS-AI-001: summary of one version, with the cited passages. */
export async function summarizeDocument(ctx: TenantContext, documentId: string, versionId: string | null, deps: AiDeps = {}): Promise<AiResult<AiAnswer>> {
  if (!enabled(deps)) return { ok: false, reason: 'not_configured' };
  const { src, picked, data } = await documentPrompt(ctx, documentId, versionId, null, deps);
  await aiSourcesRepo(deps.db).record(ctx, 'document.ai_summary', src.doc, { version: src.version.versionNo });
  const res = await send(ctx, buildSummaryPrompt(data, deps.locale), deps);
  return res.ok ? { ok: true, value: { content: res.value, sources: citedSections(res.value, picked) } } : res;
}

/** DMS-AI-002: one question about one version (the most relevant sections are sent), answered with sources. */
export async function askDocument(ctx: TenantContext, documentId: string, versionId: string | null, question: string, history: ChatTurn[], deps: AiDeps = {}): Promise<AiResult<AiAnswer>> {
  if (!enabled(deps)) return { ok: false, reason: 'not_configured' };
  const { prompt, picked } = await documentQuestion(ctx, documentId, versionId, question, history, deps);
  const res = await send(ctx, prompt, deps);
  return res.ok ? { ok: true, value: { content: res.value, sources: citedSections(res.value, picked) } } : res;
}

/** DMS-AI-002 with the answer streamed (same rules as askDocument); the sources follow from the full answer. */
export async function askDocumentStream(ctx: TenantContext, documentId: string, versionId: string | null, question: string, history: ChatTurn[], deps: AiDeps = {}): Promise<AiResult<AiStreamAnswer>> {
  if (!enabled(deps)) return { ok: false, reason: 'not_configured' };
  const { prompt, picked } = await documentQuestion(ctx, documentId, versionId, question, history, deps);
  const res = await sendStream(ctx, prompt, deps);
  return res.ok ? { ok: true, value: { deltas: res.value, sources: (content) => citedSections(content, picked) } } : res;
}

/** The prompt for a question about one version, and the sections it quotes (the question is audited). */
async function documentQuestion(ctx: TenantContext, documentId: string, versionId: string | null, question: string, history: ChatTurn[], deps: AiDeps) {
  const { src, picked, data } = await documentPrompt(ctx, documentId, versionId, question, deps);
  await aiSourcesRepo(deps.db).record(ctx, 'document.ai_question', src.doc, { version: src.version.versionNo });
  return { prompt: buildDocumentQuestionPrompt(data, question, history, deps.locale), picked };
}

/** DMS-AI-004: plain-language change summary from the app's own comparison of two visible versions. */
export async function summarizeChanges(ctx: TenantContext, documentId: string, aId: string, bId: string, deps: AiDeps = {}): Promise<AiResult<AiAnswer>> {
  if (!enabled(deps)) return { ok: false, reason: 'not_configured' };
  const doc = await aiSourcesRepo(deps.db).assertNotConfidential(ctx, documentId);
  const cmp = await documentsRepo(deps.db).compare(ctx, documentId, aId, bId);
  const value = (field: string, v: unknown) => (Array.isArray(v) ? v.join(', ') : field === 'confidentiality' && typeof v === 'string' ? CONFIDENTIALITY_LABEL[v as 'internal'] ?? v : v == null ? '' : String(v));
  const lines: string[] = [];
  let used = 0, truncated = cmp.text.kind !== 'diff' || cmp.text.truncated;
  if (cmp.text.kind === 'diff') {
    for (const r of cmp.text.rows) {
      if (r.kind !== 'add' && r.kind !== 'del') continue;
      if (used + r.text.length > TEXT_BUDGET) { truncated = true; break; }
      lines.push(`${r.kind === 'add' ? '+' : '-'} ${r.text}`); used += r.text.length;
    }
  }
  if (cmp.text.kind === 'missing' && cmp.metadata.length === 0) throw noText();
  await aiSourcesRepo(deps.db).record(ctx, 'document.ai_changes', doc, { from: cmp.a.versionNo, version: cmp.b.versionNo });
  const res = await send(ctx, buildChangePrompt({
    document: `${doc.number} · ${doc.title}`, from: cmp.a.versionNo, to: cmp.b.versionNo, sameFile: cmp.sameFile, truncated, lines,
    metadata: cmp.metadata.map((m) => ({ field: METADATA_LABEL[m.field] ?? m.field, before: value(m.field, m.before), after: value(m.field, m.after) })),
  }, deps.locale), deps);
  return res.ok ? { ok: true, value: { content: res.value, sources: [] } } : res;
}

export interface MetadataSuggestion { title: string | null; categoryId: string | null; tags: string; effectiveDate: string | null; expiryDate: string | null; description: string | null }

/** DMS-AI-003: metadata proposal for a file just uploaded (not for Rahasia). The user accepts or edits it. */
export async function suggestMetadata(ctx: TenantContext, input: { key: string; fileName: string; folderId: string; confidentiality: string }, deps: AiDeps = {}): Promise<AiResult<MetadataSuggestion>> {
  if (!enabled(deps)) return { ok: false, reason: 'not_configured' };
  if (input.confidentiality === 'confidential') throw new DomainError(msg('Dokumen Rahasia tidak pernah dikirim ke AI.'));
  const { maxBytes } = await documentsRepo(deps.db).limits(ctx);
  const text = await aiSourcesRepo(deps.db).uploadText(ctx, input, maxBytes);
  if (!text) throw noText();
  const cats = await orgRepo(deps.db).categoryOptions(ctx);
  const res = await send(ctx, buildSuggestPrompt({ fileName: input.fileName, today: deps.today ?? todayWib(), categories: cats, text }), deps);
  if (!res.ok) return res;
  const s = parseSuggestion(res.value, cats.map((c) => c.code));
  if (!s) return { ok: false, reason: 'error' };
  return { ok: true, value: {
    title: s.title, categoryId: cats.find((c) => c.code === s.categoryCode)?.id ?? null, tags: s.tags.join(', '),
    effectiveDate: s.effectiveDate, expiryDate: s.expiryDate, description: s.description,
  } };
}

/** DMS-AI-005 "Tanya AI": questions over the metadata of documents the caller may open (Rahasia left out). */
export async function askCatalog(ctx: TenantContext, viewer: Viewer, question: string, history: ChatTurn[], deps: AiDeps = {}): Promise<AiResult<AiAnswer>> {
  if (!enabled(deps)) return { ok: false, reason: 'not_configured' };
  const res = await send(ctx, await catalogQuestion(ctx, viewer, question, history, deps), deps);
  return res.ok ? { ok: true, value: { content: res.value, sources: [] } } : res;
}

/** DMS-AI-005 with the answer streamed (same data and rules as askCatalog). */
export async function askCatalogStream(ctx: TenantContext, viewer: Viewer, question: string, history: ChatTurn[], deps: AiDeps = {}): Promise<AiResult<AiStreamAnswer>> {
  if (!enabled(deps)) return { ok: false, reason: 'not_configured' };
  const res = await sendStream(ctx, await catalogQuestion(ctx, viewer, question, history, deps), deps);
  return res.ok ? { ok: true, value: { deltas: res.value, sources: () => [] } } : res;
}

/** The catalog prompt: metadata of the documents the caller may open, Rahasia left out. */
async function catalogQuestion(ctx: TenantContext, viewer: Viewer, question: string, history: ChatTurn[], deps: AiDeps): Promise<string> {
  const today = deps.today ?? todayWib();
  const found = await documentsRepo(deps.db).search(ctx, documentSearchParams.parse({ sort: 'updated' }), CATALOG_MAX);
  const rows = found.rows.filter((r) => r.confidentiality !== 'confidential').map((r) => ({
    number: r.number, title: r.title, category: r.categoryName, status: STATUS_LABEL[r.status], folder: r.folderName, owner: r.ownerName,
    effectiveDate: r.effectiveDate, expiryDate: r.expiryDate, updated: todayWib(r.updatedAt), confidentiality: CONFIDENTIALITY_LABEL[r.confidentiality],
  }));
  const data = catalogData({ name: viewer.name, role: roleName(ctx) }, today, rows, Math.max(0, found.total - found.rows.length));
  return buildCatalogQuestionPrompt(data, question, history, deps.locale);
}
