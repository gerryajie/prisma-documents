'use client';

import { ArrowUp, Check, Copy, Quote, RefreshCw, RotateCcw, Sparkles, Wand2 } from 'lucide-react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/display';
import { useT } from '@/i18n/client';
import { cn } from '@/lib/utils';
import { suggestMetadataAction, summarizeChangesAction, summarizeDocumentAction, type AiActionResult } from './actions';
import { HISTORY_MAX_TURNS, QUESTION_MAX, type ChatTurn } from './prompts';
import type { MetadataSuggestion } from './service';
import { askStream } from './stream-client';

type Source = { n: number; text: string };
const ICON = 'grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-ember-50 to-ember-100 text-ember-600 ring-1 ring-inset ring-ember-100 dark:from-ember-500/20 dark:to-ember-400/10 dark:text-ember-300 dark:ring-white/10';

/** "Still working" after 8 s: cold Gateway calls can take about a minute. */
function useSlow(pending: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const id = setTimeout(() => setSlow(true), 8000);
    return () => { clearTimeout(id); setSlow(false); };
  }, [pending]);
  return slow;
}

function Thinking({ slow }: { slow: boolean }) {
  const t = useT();
  return (
    <div className="w-full max-w-md space-y-2 pt-1" aria-label={t('AI sedang menyiapkan jawaban')}>
      {[90, 75, 60].map((w) => <div key={w} className="h-3 animate-pulse rounded bg-surface-muted" style={{ width: `${w}%` }} />)}
      {slow && <p className="pt-1 text-xs text-muted">{t('Masih memproses. Permintaan pertama setelah AI lama tidak dipakai bisa memakan waktu hingga sekitar 1 menit.')}</p>}
    </div>
  );
}

/** The passages an answer cites, quoted from the app's own copy of the document text (DMS-AI-002). */
function Sources({ sources }: { sources: Source[] }) {
  const t = useT();
  if (!sources.length) return null;
  return (
    <div className="mt-2 space-y-1.5" data-testid="ai-sources">
      <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-muted"><Quote className="size-3" aria-hidden="true" /> {t('Kutipan dari dokumen')}</p>
      {sources.map((s) => (
        <blockquote key={s.n} className="border-l-2 border-ember-300 pl-3 text-xs text-muted dark:border-ember-500/60">
          <span className="mr-1 font-medium text-foreground">§{s.n}</span>{s.text.length > 420 ? `${s.text.slice(0, 419)}…` : s.text}
        </blockquote>
      ))}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
    {copied ? <Check /> : <Copy />}{copied ? t('Tersalin') : t('Salin')}</Button>;
}

type Message = { id: number; role: 'user'; content: string } | { id: number; role: 'assistant'; content: string; sources: Source[] } | { id: number; role: 'error'; content: string; question: string };

/**
 * Question-and-answer chat (pattern CRM-D-019): over the catalog, or about one document version when `target` is set.
 * The answer is shown while it is generated (`/api/ai/ask`). The conversation lives only in this browser tab (not stored);
 * the last HISTORY_MAX_TURNS turns go along as context. Answers are plain text, never HTML.
 */
export function AiChat({ target, enabled, title, intro, suggestions, placeholder, compact = false }: {
  target?: { documentId: string; versionId: string | null }; enabled: boolean; title: string; intro: string; suggestions: string[]; placeholder: string; compact?: boolean;
}) {
  const t = useT();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  /** The answer so far while it streams in (null until the first words arrive). */
  const [streamed, setStreamed] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const slow = useSlow(pending);
  const nextId = useRef(1);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [messages, pending, streamed]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const send = (raw: string) => {
    const question = raw.trim();
    if (!enabled || pending || question.length < 2) return;
    const base = messages.at(-1)?.role === 'error' ? messages.slice(0, -2) : messages;
    const history: ChatTurn[] = base.filter((m): m is Exclude<Message, { role: 'error' }> => m.role !== 'error')
      .slice(-HISTORY_MAX_TURNS).map((m) => ({ role: m.role, content: m.content }));
    setMessages([...base, { id: nextId.current++, role: 'user', content: question }]);
    setDraft('');
    setPending(true);
    const controller = new AbortController();
    abortRef.current = controller;
    void (async () => {
      try {
        const res = await askStream({ question, history, ...target }, setStreamed, controller.signal, t('Layanan AI sedang tidak tersedia. Coba lagi nanti.'));
        setMessages((m) => [...m, res.ok ? { id: nextId.current++, role: 'assistant', content: res.content, sources: res.sources }
          : { id: nextId.current++, role: 'error', content: res.error, question }]);
        inputRef.current?.focus();
      } catch { /* aborted: the page was left */ } finally {
        setStreamed(null);
        setPending(false);
      }
    })();
  };

  return (
    <div className={cn('flex flex-col', compact ? 'max-h-[34rem]' : 'min-h-[calc(100dvh-13rem)]')}>
      <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
        <p className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4 text-ember-600 dark:text-ember-400" aria-hidden="true" /> {title}</p>
        {messages.length > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => { setMessages([]); setDraft(''); }} disabled={pending}><RotateCcw /> {t('Percakapan baru')}</Button>}
      </div>
      <div ref={listRef} className="flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-5" aria-live="polite">
        {messages.length === 0 && (
          <div className={cn('mx-auto flex max-w-xl flex-col items-center text-center', compact ? 'py-2' : 'py-8')}>
            {!compact && <span className={cn(ICON, 'size-11')}><Sparkles className="size-5" aria-hidden="true" /></span>}
            <p className={cn('text-sm text-muted', !compact && 'mt-3')}>{enabled ? intro : t('Fitur AI belum dikonfigurasi untuk lingkungan ini.')}</p>
            {enabled && suggestions.length > 0 && (
              <div className={cn('mt-4 grid w-full gap-2', !compact && 'sm:grid-cols-2')}>
                {suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => send(s)} className="rounded-lg border bg-surface px-3 py-2 text-left text-sm transition-colors hover:border-primary/40 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{s}</button>
                ))}
              </div>
            )}
          </div>
        )}
        {messages.map((m) => m.role === 'user' ? (
          <div key={m.id} className="flex justify-end"><p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground">{m.content}</p></div>
        ) : (
          <div key={m.id} className="flex gap-3">
            <span className={cn(ICON, 'mt-0.5 size-7')}><Sparkles className="size-3.5" aria-hidden="true" /></span>
            {m.role === 'error' ? (
              <div className="min-w-0 space-y-2">
                <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{m.content}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => send(m.question)} disabled={pending}><RotateCcw /> {t('Coba lagi')}</Button>
              </div>
            ) : (
              <div className="min-w-0 max-w-[90%]">
                <p data-testid="ai-chat-answer" className="whitespace-pre-wrap text-sm leading-relaxed">{m.content}</p>
                <Sources sources={m.sources} />
                <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted"><span>{t('Prisma AI Assistant · bisa keliru')}</span><CopyButton text={m.content} /></div>
              </div>
            )}
          </div>
        ))}
        {pending && streamed ? (
          <div className="flex gap-3" aria-hidden="true">
            <span className={cn(ICON, 'mt-0.5 size-7')}><Sparkles className="size-3.5 animate-pulse" /></span>
            <p className="min-w-0 max-w-[90%] whitespace-pre-wrap text-sm leading-relaxed">{streamed.trimStart()}<span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-current align-middle opacity-50" /></p>
          </div>
        ) : pending && <div className="flex gap-3"><span className={cn(ICON, 'mt-0.5 size-7')}><Sparkles className="size-3.5 animate-pulse" aria-hidden="true" /></span><Thinking slow={slow} /></div>}
      </div>
      <form className="border-t p-3" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
        <div className="flex items-end gap-2 rounded-lg border bg-surface px-3 py-2 focus-within:ring-2 focus-within:ring-ring">
          <label htmlFor={compact ? 'ai-doc-question' : 'ai-question'} className="sr-only">{t('Pertanyaan untuk AI')}</label>
          <textarea id={compact ? 'ai-doc-question' : 'ai-question'} ref={inputRef} rows={1} value={draft} maxLength={QUESTION_MAX} disabled={!enabled}
            onChange={(e) => setDraft(e.target.value)} data-testid="ai-question"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }}
            placeholder={enabled ? placeholder : t('Fitur AI belum dikonfigurasi')}
            className="max-h-40 min-h-9 flex-1 resize-none bg-transparent py-1.5 text-sm outline-none placeholder:text-muted [field-sizing:content]" />
          <Button type="submit" size="icon" className="size-8 shrink-0" aria-label={t('Kirim pertanyaan')} disabled={!enabled || pending || draft.trim().length < 2}><ArrowUp /></Button>
        </div>
        <p className="mt-1.5 px-1 text-[11px] text-muted">{t('Enter untuk kirim, Shift+Enter untuk baris baru · Percakapan tidak disimpan.')}</p>
      </form>
    </div>
  );
}

/** One AI request with its result, retry and copy (summaries). */
function useAiRun(fn: () => Promise<AiActionResult>) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<AiActionResult | null>(null);
  const slow = useSlow(pending);
  return { pending, slow, result, run: () => start(async () => setResult(await fn())) };
}

function AiOutput({ ai, label }: { ai: ReturnType<typeof useAiRun>; label: string }) {
  const t = useT();
  const { pending, slow, result } = ai;
  return (
    <div aria-live="polite">
      {pending && <Thinking slow={slow} />}
      {!pending && result && !result.ok && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{result.error}</p>}
      {!pending && result?.ok && (
        <div className="rounded-lg border bg-surface-muted/40">
          <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
            <span className="text-xs font-medium text-muted">{label}</span>
            <div className="flex gap-1"><Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={ai.run}><RefreshCw /> {t('Ulangi')}</Button><CopyButton text={result.content} /></div>
          </div>
          <div className="px-4 py-3">
            <p data-testid="ai-output" className="whitespace-pre-wrap text-sm leading-relaxed">{result.content}</p>
            <Sources sources={result.sources} />
          </div>
          <p className="border-t px-4 py-2 text-[11px] text-muted">{t('Dibuat oleh Prisma AI Assistant. Bisa keliru: periksa dengan dokumennya sebelum dipakai.')}</p>
        </div>
      )}
    </div>
  );
}

/**
 * DMS-AI-001/002 on the document page: summary and questions about the version shown. Rahasia documents and files
 * without readable text get an explanation instead (the server refuses them too).
 */
export function DocumentAiPanel({ documentId, versionId, versionNo, enabled, blocked }: {
  documentId: string; versionId: string; versionNo: number; enabled: boolean; blocked: 'confidential' | 'no_text' | null;
}) {
  const t = useT();
  const summary = useAiRun(() => summarizeDocumentAction(documentId, versionId));
  const off = !enabled || blocked !== null;
  return (
    <Card data-testid="document-ai">
      <CardHeader className="items-center">
        <CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-ember-600 dark:text-ember-400" aria-hidden="true" /> Prisma AI Assistant</CardTitle>
        {!off && <Button type="button" variant="outline" onClick={summary.run} disabled={summary.pending} data-testid="ai-summarize"><Wand2 /> {t('Ringkas versi {v}', { v: versionNo })}</Button>}
      </CardHeader>
      {off ? (
        <p className="border-t px-5 py-4 text-sm text-muted" data-testid="ai-blocked">{blocked === 'confidential'
          ? t('Dokumen Rahasia tidak pernah dikirim ke AI, jadi ringkasan dan tanya isi tidak tersedia untuk dokumen ini.')
          : blocked === 'no_text' ? t('Teks versi ini tidak dapat dibaca (misalnya hasil pindaian atau gambar), jadi AI tidak dapat membacanya.')
            : t('Fitur AI belum dikonfigurasi untuk lingkungan ini.')}</p>
      ) : <>
        {(summary.pending || summary.result) && <div className="border-t px-5 py-4"><AiOutput ai={summary} label={t('Ringkasan versi {v}', { v: versionNo })} /></div>}
        <div className="border-t">
          <AiChat compact enabled title={t('Tanya isi dokumen')} target={{ documentId, versionId }}
            intro={t('Jawaban hanya dari isi versi {v} dan menunjukkan bagian sumbernya.', { v: versionNo })}
            suggestions={[t('Apa kewajiban utama di dokumen ini?'), t('Tanggal atau tenggat apa saja yang disebut?')]}
            placeholder={t('Tanya tentang isi dokumen ini…')} />
        </div>
      </>}
    </Card>
  );
}

/** DMS-AI-004 on the compare page: what changed, in plain language. */
export function ChangeSummaryCard({ documentId, aId, bId, from, to, enabled, blocked }: {
  documentId: string; aId: string; bId: string; from: number; to: number; enabled: boolean; blocked: boolean;
}) {
  const t = useT();
  const ai = useAiRun(() => summarizeChangesAction(documentId, aId, bId));
  return (
    <Card className="mb-6" data-testid="change-ai">
      <CardHeader className="items-center">
        <div>
          <CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-ember-600 dark:text-ember-400" aria-hidden="true" /> {t('Ringkasan perubahan')}</CardTitle>
          <p className="mt-0.5 text-[13px] text-muted">{blocked ? t('Dokumen Rahasia tidak pernah dikirim ke AI.') : enabled
            ? t('Prisma AI Assistant menjelaskan perbedaan versi {a} dan {b} dalam bahasa biasa.', { a: from, b: to }) : t('Fitur AI belum dikonfigurasi untuk lingkungan ini.')}</p>
        </div>
        {enabled && !blocked && <Button type="button" variant="outline" onClick={ai.run} disabled={ai.pending} data-testid="ai-changes"><Wand2 /> {t('Ringkas perubahan')}</Button>}
      </CardHeader>
      {(ai.pending || ai.result) && <div className="border-t px-5 py-4"><AiOutput ai={ai} label={t('Versi {a} → {b}', { a: from, b: to })} /></div>}
    </Card>
  );
}

/** DMS-AI-003 in the upload form: proposes title, category, tags, dates and description; the user edits before saving. */
export function SuggestMetadataButton({ input, onApply, confidential }: {
  input: () => { key: string; fileName: string; folderId: string; confidentiality: string }; onApply: (s: MetadataSuggestion) => void; confidential: boolean;
}) {
  const t = useT();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const slow = useSlow(pending);
  if (confidential) return <p className="text-xs text-muted" data-testid="suggest-blocked">{t('Usulan AI tidak tersedia untuk dokumen Rahasia.')}</p>;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" loading={pending} data-testid="ai-suggest" onClick={() => start(async () => {
        setMessage(null);
        const res = await suggestMetadataAction(input());
        if (!res.ok) { setMessage({ ok: false, text: res.error }); return; }
        onApply(res.value);
        setMessage({ ok: true, text: t('Usulan Prisma AI Assistant diisikan. Periksa dan ubah bila perlu sebelum menyimpan.') });
      })}><Sparkles /> {t('Usulkan metadata dengan AI')}</Button>
      {pending && slow && <span className="text-xs text-muted">{t('Masih memproses…')}</span>}
      {message && <p role={message.ok ? 'status' : 'alert'} className={cn('text-xs', message.ok ? 'text-muted' : 'text-danger')} data-testid="ai-suggest-message">{message.text}</p>}
    </div>
  );
}
