/**
 * Transactional email through the HTTP API of Polpo Mail or Resend (no SDK). Off unless POLPO_API_TOKEN, or
 * RESEND_API_KEY and EMAIL_FROM, are set; the app
 * then keeps showing temporary passwords on screen only, as before. A failed send never fails the action: the result
 * says whether the message went out, and the screen keeps the password as a fallback.
 */
const RESEND_URL = 'https://api.resend.com/emails';
const POLPO_URL = 'https://polpomail.com/api/v1/messages/send';

/** Polpo Mail: POLPO_API_TOKEN (a `pm_` token with the send scope). Resend: RESEND_API_KEY and EMAIL_FROM. */
export function emailProvider(): 'polpo' | 'resend' | null {
  if (process.env.POLPO_API_TOKEN?.trim()) return 'polpo';
  if (process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim()) return 'resend';
  return null;
}

export const emailConfigured = () => emailProvider() !== null;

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

/** Kop surat (letterhead) of PT Prisma Centra Nusantara: the same on every message of the Prisma ecosystem. */
export const LETTERHEAD = {
  company: `PT Prisma Centra Nusantara`,
  address: `Padasuka 1 No. 27, Karawaci, Tangerang, Banten`,
  phone: `+62 895 1997 5297`,
  email: `sales@prismatech.co.id`,
  website: `prismatech.co.id`,
  url: `https://prismatech.co.id`,
  /** Small PNG (91×112, the PCN mark) served by the PCN portal; mail apps that block images show the alt text and the name. */
  logo: `https://pcn.prismatech.co.id/email-logo.png`,
} as const;

const FONT = `font-family:Arial,Helvetica,sans-serif`;
const NAVY = `#0b2a4a`;
const BLUE = `#155e8a`;
const MUTED = `#5b6b7f`;

/**
 * Table layout with inline styles, so it renders the same in Gmail, Outlook and phone mail apps: the PCN letterhead
 * (logo, company, address, contact, gradient rule), the message, then the small print and a navy band.
 */
export function renderEmail(c: EmailContent): { html: string; text: string } {
  const L = LETTERHEAD;
  const p = (s: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#1f2937">${esc(s)}</p>`;
  const code = c.code
    ? `<p style="margin:4px 0 6px;font-size:13px;color:${MUTED}">${esc(c.code.label)}</p>`
      + `<p style="margin:0 0 18px;padding:12px 16px;border:1px solid #c9d6e3;border-left:4px solid #1d8fc4;border-radius:8px;background:#f4f8fc;font-family:Consolas,Menlo,monospace;font-size:20px;letter-spacing:2px;color:${NAVY}">${esc(c.code.value)}</p>`
    : ``;
  const action = c.action
    ? `<p style="margin:8px 0 22px"><a href="${esc(c.action.url)}" style="display:inline-block;padding:12px 24px;border-radius:8px;background:${NAVY};color:#ffffff;font-size:15px;font-weight:600;text-decoration:none">${esc(c.action.label)}</a></p>`
      + `<p style="margin:0 0 14px;font-size:12px;line-height:1.5;color:${MUTED};word-break:break-all">${esc(c.action.url)}</p>`
    : ``;
  // The product name as a label under the rule, unless the message comes from the company itself.
  const label = c.brand.trim().toLowerCase() === L.company.toLowerCase()
    ? ``
    : `<p style="margin:0 0 18px;${FONT};font-size:12px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:${BLUE}">${esc(c.brand)}</p>`;
  const link = (href: string, text: string) => `<a href="${esc(href)}" style="color:${BLUE};text-decoration:none">${esc(text)}</a>`;
  const kop = `<tr><td style="padding:24px 28px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>`
    + `<td width="46" valign="middle" style="width:46px"><img src="${esc(L.logo)}" width="46" height="56" alt="PCN" style="display:block;border:0;outline:none;width:46px;height:56px"></td>`
    + `<td valign="middle" style="padding-left:14px;${FONT}">`
    + `<p style="margin:0 0 3px;font-size:16px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:${NAVY}">${esc(L.company)}</p>`
    + `<p style="margin:0;font-size:12px;line-height:1.5;color:${MUTED}">${esc(L.address)}</p>`
    + `<p style="margin:0;font-size:12px;line-height:1.5;color:${MUTED}">${esc(L.phone)} &middot; ${link(`mailto:${L.email}`, L.email)} &middot; ${link(L.url, L.website)}</p>`
    + `</td></tr></table></td></tr>`
    + `<tr><td style="padding:0 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>`
    + `<td height="4" style="height:4px;line-height:4px;font-size:0;border-radius:2px;background-color:#1d8fc4;background-image:linear-gradient(90deg,${NAVY},#1d8fc4,#36c1b3)">&nbsp;</td>`
    + `</tr></table></td></tr>`;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(c.subject)}</title></head>`
    + `<body style="margin:0;padding:0;background:#eef2f7">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(c.paragraphs[0] ?? c.subject)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7;padding:28px 12px"><tr><td align="center">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #dbe3ec;border-radius:12px;overflow:hidden">`
    + kop
    + `<tr><td style="padding:22px 28px 8px;${FONT}">${label}${p(c.greeting)}${c.paragraphs.map(p).join(``)}${code}${action}</td></tr>`
    + `<tr><td style="padding:14px 28px 18px;border-top:1px solid #e5ebf2;${FONT}">${c.footer.map((f) => `<p style="margin:0 0 6px;font-size:12px;line-height:1.5;color:${MUTED}">${esc(f)}</p>`).join(``)}</td></tr>`
    + `<tr><td style="padding:12px 28px;background:${NAVY};${FONT};font-size:11px;line-height:1.5;color:#c8d6e5">${esc(L.company)} &middot; ${esc(L.address)}</td></tr>`
    + `</table></td></tr></table></body></html>`;
  const text = [L.company.toUpperCase(), L.address, `${L.phone} · ${L.email} · ${L.website}`, `————————————————————————`, ``,
    ...(label ? [c.brand, ``] : []), c.greeting, ``, ...c.paragraphs.flatMap((s) => [s, ``]),
    ...(c.code ? [`${c.code.label}: ${c.code.value}`, ``] : []), ...(c.action ? [`${c.action.label}: ${c.action.url}`, ``] : []), `--`, ...c.footer].join(`\n`);
  return { html, text };
}

/** Sends one message. Returns false (and logs the status, never the key or the content) when it did not go out. */
export async function sendEmail(c: EmailContent): Promise<boolean> {
  const provider = emailProvider();
  if (!provider) return false;
  const { html, text } = renderEmail(c);
  const from = process.env.EMAIL_FROM?.trim();
  const replyTo = process.env.EMAIL_REPLY_TO?.trim();
  // Polpo Mail sends from the token's mailbox (EMAIL_FROM is optional and must be that address or one of its
  // aliases); save_sent false keeps these notices out of the mailbox's Sent folder.
  const request = provider === 'polpo'
    ? { url: POLPO_URL, key: process.env.POLPO_API_TOKEN!.trim(), body: { to: [c.to], subject: c.subject, html, text, save_sent: false, ...(from ? { from } : {}), ...(replyTo ? { reply_to: replyTo } : {}) } }
    : { url: RESEND_URL, key: process.env.RESEND_API_KEY!.trim(), body: { from, to: [c.to], subject: c.subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) } };
  try {
    const res = await fetch(request.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${request.key}`, 'content-type': 'application/json' },
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(10_000),
    });
    const detail = await res.text().catch(() => '');
    // Polpo answers 202 with status sent | partial | scheduled; with one recipient, anything but 'sent' failed.
    if (!res.ok || (provider === 'polpo' && !/"status"\s*:\s*"sent"/.test(detail))) {
      console.error(`[email] ${provider} send failed`, res.status, detail.slice(0, 300));
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[email] ${provider} send failed`, err instanceof Error ? err.message : err);
    return false;
  }
}
