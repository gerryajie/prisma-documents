/**
 * Transactional email through Resend's HTTP API (no SDK). Off unless RESEND_API_KEY and EMAIL_FROM are set; the app
 * then keeps showing temporary passwords on screen only, as before. A failed send never fails the action: the result
 * says whether the message went out, and the screen keeps the password as a fallback.
 */
const RESEND_URL = 'https://api.resend.com/emails';

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());

export interface EmailContent {
  to: string;
  subject: string;
  /** Sender name shown in the header (the app name). */
  brand: string;
  /** First line of the body, e.g. "Halo, Dewi". */
  greeting: string;
  paragraphs: string[];
  /** A highlighted value such as a temporary password, shown in its own box. */
  code?: { label: string; value: string };
  action?: { label: string; url: string };
  /** Small print under the body. */
  footer: string[];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Plain table layout with inline styles, so it renders the same in Gmail, Outlook and phone mail apps. */
export function renderEmail(c: EmailContent): { html: string; text: string } {
  const p = (s: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#1f2937">${esc(s)}</p>`;
  const code = c.code
    ? `<p style="margin:4px 0 6px;font-size:13px;color:#6b7280">${esc(c.code.label)}</p>`
      + `<p style="margin:0 0 18px;padding:12px 16px;border:1px solid #d1d5db;border-radius:8px;background:#f3f4f6;font-family:Consolas,Menlo,monospace;font-size:20px;letter-spacing:2px;color:#111827">${esc(c.code.value)}</p>`
    : '';
  const action = c.action
    ? `<p style="margin:8px 0 22px"><a href="${esc(c.action.url)}" style="display:inline-block;padding:12px 22px;border-radius:8px;background:#134a8c;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none">${esc(c.action.label)}</a></p>`
      + `<p style="margin:0 0 14px;font-size:12px;line-height:1.5;color:#6b7280;word-break:break-all">${esc(c.action.url)}</p>`
    : '';
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(c.subject)}</title></head>`
    + `<body style="margin:0;padding:0;background:#f5f7fb"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f7fb;padding:24px 12px"><tr><td align="center">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px">`
    + `<tr><td style="padding:20px 28px;border-bottom:1px solid #e5e7eb;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#134a8c">${esc(c.brand)}</td></tr>`
    + `<tr><td style="padding:24px 28px;font-family:Arial,Helvetica,sans-serif">${p(c.greeting)}${c.paragraphs.map(p).join('')}${code}${action}</td></tr>`
    + `<tr><td style="padding:16px 28px;border-top:1px solid #e5e7eb;font-family:Arial,Helvetica,sans-serif">${c.footer.map((f) => `<p style="margin:0 0 6px;font-size:12px;line-height:1.5;color:#6b7280">${esc(f)}</p>`).join('')}</td></tr>`
    + `</table></td></tr></table></body></html>`;
  const text = [c.brand, '', c.greeting, '', ...c.paragraphs.flatMap((s) => [s, '']),
    ...(c.code ? [`${c.code.label}: ${c.code.value}`, ''] : []), ...(c.action ? [`${c.action.label}: ${c.action.url}`, ''] : []), '--', ...c.footer].join('\n');
  return { html, text };
}

/** Sends one message. Returns false (and logs the status, never the key or the content) when it did not go out. */
export async function sendEmail(c: EmailContent): Promise<boolean> {
  if (!emailConfigured()) return false;
  const { html, text } = renderEmail(c);
  const replyTo = process.env.EMAIL_REPLY_TO?.trim();
  try {
    const res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: process.env.EMAIL_FROM!.trim(), to: [c.to], subject: c.subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error('[email] send failed', res.status, (await res.text().catch(() => '')).slice(0, 300));
      return false;
    }
    return true;
  } catch (err) {
    console.error('[email] send failed', err instanceof Error ? err.message : err);
    return false;
  }
}
