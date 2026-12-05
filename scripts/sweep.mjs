/**
 * Verification sweep (TASKS D11) against a running production build with the demo data seeded:
 *   DEMO_PASSWORD=... pnpm db:seed && pnpm build && PORT=3111 pnpm start
 *   DEMO_PASSWORD=... node scripts/sweep.mjs [outDir]          (the password is never printed)
 * 1. Layout/a11y: every page x 390/768/1440 x light/dark for owner, manager and staff: horizontal overflow, controls
 *    without an accessible name, fields without a label, duplicate ids, images without alt, console errors.
 *    The checker is self-tested first on a deliberately broken page.
 * 2. EN/ZH: interface text (headings, table heads, buttons, labels, navigation) must not contain Indonesian UI words;
 *    a counter-check proves the detector finds them on the Indonesian pages.
 * 3. Access (DMS-FR-012, DMS-NFR-003): for a manager and two staff, the raw HTML and the RSC payload of every page
 *    (lists, search, folders, dashboard, reviews, notifications, trash, audit, and the pages of documents they may
 *    not open) must not contain the titles or text of Rahasia documents, Terbatas documents outside their
 *    Kontribusi folders, or other people's drafts; file links of those versions answer 404. Positive controls prove
 *    the probe sees what it should (owner, an appointed reader, a file the user may read). Anonymous requests go to
 *    /login; security headers are present.
 * Exit code 1 when anything is found.
 */
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.SWEEP_BASE_URL ?? 'http://localhost:3111', OUT = process.argv[2] ?? '.sweep';
const DOMAIN = 'nusantaraniaga.example';
mkdirSync(OUT, { recursive: true });
const pw = process.env.DEMO_PASSWORD;
if (!pw) { console.log('DEMO_PASSWORD is not set'); process.exit(2); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const problems = [];
let pages = 0;

/** Runs in the page: returns a list of human-readable findings. */
function audit() {
  const out = [];
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && (r.width > 0 || r.height > 0 || el.closest('.sr-only')); };
  const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || (el.getAttribute('aria-labelledby') || '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ') || el.textContent || el.querySelector('img')?.alt || '').trim();
  if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`horizontal overflow (${document.documentElement.scrollWidth} > ${window.innerWidth})`);
  for (const el of document.querySelectorAll('button, a[href], [role=button], [role=tab], [role=menuitem], [role=radio], [role=option]')) {
    if (visible(el) && !name(el)) out.push(`unnamed ${el.tagName.toLowerCase()}: ${el.outerHTML.slice(0, 120)}`);
  }
  for (const el of document.querySelectorAll('input:not([type=hidden]), select, textarea')) {
    if (!visible(el) && !el.closest('label')) continue;
    const labelled = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.getAttribute('title');
    if (!labelled) out.push(`unlabelled field: ${el.outerHTML.slice(0, 120)}`);
  }
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id).filter(Boolean);
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) out.push(`duplicate id "${id}"`);
  for (const img of document.querySelectorAll('img:not([alt])')) out.push(`img without alt: ${img.outerHTML.slice(0, 100)}`);
  return out;
}

// Self-test: the checker must catch a broken page.
{
  const p = await browser.newPage(); await p.setViewport({ width: 390, height: 800 });
  await p.setContent('<main><button></button><input><div id="x"></div><div id="x"></div><img src="data:,"><div style="width:900px">wide</div></main>');
  const found = await p.evaluate(audit);
  const expected = ['horizontal overflow', 'unnamed button', 'unlabelled field', 'duplicate id', 'img without alt'];
  const missed = expected.filter((e) => !found.some((f) => f.startsWith(e)));
  if (missed.length) { console.log('SELF-TEST FAILED, missed:', missed); process.exit(1); }
  console.log('self-test OK (broken page detected:', found.length, 'findings)');
  await p.close();
}

async function login(user) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage(); await page.setViewport({ width: 1440, height: 900 });
  const errors = []; page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 160))); page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
  await page.type('input[name=email]', `${user}@${DOMAIN}`); await page.type('input[name=password]', pw); await page.click('button[type=submit]');
  await page.waitForFunction(() => location.pathname === '/dashboard', { timeout: 30000 });
  return { ctx, page, errors };
}

async function sweep(who, page, errors, paths) {
  for (const path of paths) {
    for (const theme of ['light', 'dark']) {
      await page.evaluate((th) => localStorage.setItem('theme', th), theme);
      for (const width of [390, 768, 1440]) {
        await page.setViewport({ width, height: 900 });
        errors.length = 0;
        await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle0' });
        const found = await page.evaluate(audit);
        // The PDF viewer inside the preview frame logs its own messages; they are not the app's.
        for (const f of [...found, ...errors.filter((e) => !/pdf|Failed to load resource: the server responded with a status of 404/i.test(e)).map((e) => `console: ${e}`)]) problems.push(`${who} ${path} ${width} ${theme}: ${f}`);
        if (width === 390 && theme === 'dark') await page.screenshot({ path: `${OUT}/${who}${path.replace(/[/?=&]/g, '_').slice(0, 60) || '_'}-390-dark.png`, fullPage: true });
      }
    }
    pages++;
  }
}

/** Raw response body as the signed-in browser receives it (HTML document, or the RSC payload with `rsc: 1`). */
const raw = (page, path, rsc = false) => page.evaluate(async (url, rsc) => {
  const res = await fetch(url, { credentials: 'include', headers: rsc ? { rsc: '1' } : {}, redirect: 'manual' });
  return { status: res.status, body: res.type === 'opaqueredirect' ? '' : await res.text() };
}, `${BASE}${path}`, rsc);

// --- Fixtures from the demo data, found as the owner (who sees everything).
const owner = await login('rahmat');
const op = owner.page;
const docs = {};
async function findDoc(title) {
  await op.goto(`${BASE}/documents?q=${encodeURIComponent(title)}`, { waitUntil: 'networkidle0' });
  const href = await op.$$eval('main a[href^="/documents/"]', (as, t) => as.find((a) => a.textContent.includes(t) && /^\/documents\/[0-9a-f-]{36}$/.test(a.getAttribute('href')))?.getAttribute('href'), title);
  if (!href) throw new Error(`demo document not found: ${title} (is the demo seeded?)`);
  await op.goto(`${BASE}${href}`, { waitUntil: 'networkidle0' });
  const file = await op.$eval('[data-testid=download-current]', (a) => a.getAttribute('href').replace(/mode=\w+/, 'mode=view'));
  docs[title] = { href, file };
  return docs[title];
}
// Never for the probed users (Rahasia; Terbatas in Keuangan; other people's drafts, review and rejection).
const SECRET_ALL = ['PKWT Sinta Dewi', 'PKWT Dimas Prakoso', 'PKWT Lina Marpaung', 'Akta Pendirian dan Perubahan Anggaran Dasar', 'Anggaran Perusahaan 2027',
  'SPT Masa PPN Oktober 2026', 'Formulir Pengajuan Reimbursement', 'Kebijakan Kerja Jarak Jauh', 'Kebijakan Anti Gratifikasi'];
const CONTENT_ALL = ['01.234.567.8-005.000', 'Sdr/i Sinta Dewi', 'angka final biaya sewa gudang']; // text inside those documents
const SECRET_BY_USER = {
  hendra: [],
  agus: ['Laporan Keuangan Tahunan 2025', 'Rencana Strategis Penjualan 2027', 'Berita Acara Stock Opname Oktober 2026'],
  rina: ['Laporan Keuangan Tahunan 2025', 'Rencana Strategis Penjualan 2027', 'Perjanjian Distribusi PT Sumber Rejeki Makmur'],
};
for (const t of [...new Set([...SECRET_ALL, ...Object.values(SECRET_BY_USER).flat()])]) await findDoc(t);
const k3 = await findDoc('SOP Keselamatan Kerja Gudang (K3)');
const retur = await findDoc('SOP Penanganan Barang Rusak dan Retur'); // in review, reviewer Dewi Lestari
const pemusnahan = await findDoc('Berita Acara Pemusnahan Barang Kedaluwarsa'); // Rina's draft
const penerimaan = await findDoc('SOP Penerimaan Barang');
await op.goto(`${BASE}/folders`, { waitUntil: 'networkidle0' });
const folderHrefs = [...new Set(await op.$$eval('main a[href^="/folders/"]', (as) => as.map((a) => a.getAttribute('href')).filter((h) => /^\/folders\/[0-9a-f-]{36}$/.test(h))))];
if (folderHrefs.length < 18) problems.push(`fixtures: only ${folderHrefs.length} folders found for the owner`);
console.log(`fixtures ready: ${Object.keys(docs).length} documents, ${folderHrefs.length} folders`);

// --- Layout / a11y sweep.
const ownerPaths = [
  '/dashboard', '/assistant', '/notifications', '/search?q=gudang', '/documents', '/documents?status=effective&sort=title', '/folders', folderHrefs[0],
  k3.href, `${k3.href}/compare`, `${k3.href}/versions/new`, '/documents/new', '/reviews', '/trash',
  '/org/departments', '/org/categories', '/settings/organization', '/settings/users', '/settings/audit',
];
await sweep('owner', op, owner.errors, ownerPaths);
const lestari = await login('lestari');
await sweep('manager', lestari.page, lestari.errors, ['/dashboard', '/reviews', retur.href, '/folders', '/documents', '/assistant']);
const rina = await login('rina');
await sweep('staff', rina.page, rina.errors, ['/dashboard', '/documents', '/folders', pemusnahan.href, '/notifications', '/trash']);

// Anonymous pages.
{
  const p = await browser.newPage();
  for (const path of ['/login', '/register']) for (const width of [390, 1440]) {
    await p.setViewport({ width, height: 900 }); await p.goto(`${BASE}${path}`, { waitUntil: 'networkidle0' });
    for (const f of await p.evaluate(audit)) problems.push(`anon ${path} ${width}: ${f}`);
  }
  pages += 2;
  await p.close();
}

// --- EN / ZH: interface text must not contain Indonesian UI words (record data such as titles is excluded).
const INDONESIAN = /\b(Belum|Simpan|Tambah|Ubah|Hapus|Semua|Dokumen|Versi|Unggah|Unduh|Tinjauan|Berlaku|Kedaluwarsa|Diarsipkan|Ditolak|Draf|Kategori|Kerahasiaan|Rahasia|Terbatas|Pemilik|Departemen|Pengguna|Pengaturan|Ringkasan|Cari|Pilih|Batal|Tidak|Tanggal|Pratinjau|Bandingkan|Riwayat|Arsipkan|Sampah|Notifikasi|Tanya|Penyimpanan|Pulihkan|Ikuti)\b/;
const indonesianHits = (page) => page.evaluate((src) => {
  const re = new RegExp(src);
  const sel = 'h1, main h2, main h3, th, button, label, legend, nav a, [role=tab], [role=radio], dt, [data-testid=ui]';
  return [...document.querySelectorAll(sel)].filter((e) => !e.closest('[data-record]')).map((e) => e.textContent.trim()).filter((s) => s && re.test(s)).slice(0, 5);
}, INDONESIAN.source);
await op.setViewport({ width: 1440, height: 900 });
let counter = 0;
for (const path of ownerPaths.slice(0, 5)) { await op.goto(`${BASE}${path}`, { waitUntil: 'networkidle0' }); counter += (await indonesianHits(op)).length; }
if (counter === 0) problems.push('EN/ZH counter-check: the detector found no Indonesian words on the Indonesian pages');
for (const [who, s, paths] of [['owner', owner, ownerPaths], ['staff', rina, ['/dashboard', '/documents', '/folders', pemusnahan.href, '/notifications']]]) {
  for (const locale of ['en', 'zh']) {
    await s.page.setCookie({ name: 'dms_locale', value: locale, url: BASE });
    await s.page.setViewport({ width: 1440, height: 900 });
    for (const path of paths) {
      await s.page.goto(`${BASE}${path}`, { waitUntil: 'networkidle0' });
      for (const h of await indonesianHits(s.page)) problems.push(`${who} ${locale} ${path}: "${h.slice(0, 80)}"`);
    }
  }
  await s.page.setCookie({ name: 'dms_locale', value: 'id', url: BASE });
}

// --- Access: what a manager and two staff must never receive (HTML and RSC payload), and file links.
const listPaths = ['/dashboard', '/documents', '/documents?q=PKWT', '/documents?q=NPWP', '/documents?q=anggaran', '/documents?status=draft', '/documents?status=in_review',
  '/documents?status=rejected', '/documents?confidentiality=confidential', '/search?q=Sinta', '/search?q=PPN', '/folders', '/reviews', '/notifications', '/trash', '/assistant',
  '/settings/audit', '/settings/users', ...folderHrefs];
let probes = 0;
for (const user of ['hendra', 'agus', 'rina']) {
  const s = user === 'rina' ? rina : await login(user);
  const markers = [...SECRET_ALL, ...CONTENT_ALL, ...SECRET_BY_USER[user]];
  const forbidden = [...SECRET_ALL, ...SECRET_BY_USER[user]].map((t) => docs[t]);
  const paths = [...listPaths, ...forbidden.flatMap((d) => [d.href, `${d.href}/compare`, `${d.href}/versions/new`])];
  for (const path of paths) for (const rsc of [false, true]) {
    const { body } = await raw(s.page, path, rsc); probes++;
    for (const m of markers) if (body.includes(m)) problems.push(`access: ${user} ${path}${rsc ? ' (rsc)' : ''} contains "${m}"`);
  }
  for (const d of forbidden) {
    const { status } = await raw(s.page, d.file); probes++;
    if (status !== 404) problems.push(`access: ${user} file ${d.file} -> ${status} (expected 404)`);
  }
  if (user !== 'rina') await s.ctx.close();
}
// Positive controls: the probe does see these.
{
  const pos = async (who, page, path, text) => { const { body } = await raw(page, path); if (!body.includes(text)) problems.push(`access probe broken? ${who} ${path} lacks "${text}"`); };
  await pos('owner', op, docs['PKWT Sinta Dewi'].href, 'PKWT Sinta Dewi');
  await pos('owner', op, '/documents?q=NPWP', 'SPT Masa PPN');
  const hendra = await login('hendra');
  await pos('hendra (appointed)', hendra.page, docs['Laporan Keuangan Tahunan 2025'].href, 'Laporan Keuangan Tahunan 2025');
  await hendra.ctx.close();
  await pos('rina', rina.page, pemusnahan.href, 'Berita Acara Pemusnahan Barang Kedaluwarsa');
  const { status } = await raw(rina.page, penerimaan.file);
  if (status !== 200 && !(status >= 300 && status < 400)) problems.push(`access probe broken? rina cannot open a file she may read (${status})`);
}
// Anonymous requests.
for (const path of ['/dashboard', k3.href, k3.file, '/api/anything']) {
  const res = await fetch(`${BASE}${path}`, { redirect: 'manual' });
  const loc = res.headers.get('location') ?? '';
  if (!(res.status >= 300 && res.status < 400 && loc.includes('/login'))) problems.push(`security: anonymous ${path} -> ${res.status} ${loc}`);
}
const head = await fetch(`${BASE}/login`);
for (const [h, want] of [['content-security-policy', "frame-ancestors 'none'"], ['x-frame-options', 'DENY'], ['x-content-type-options', 'nosniff'], ['permissions-policy', 'geolocation=()'], ['referrer-policy', 'strict-origin-when-cross-origin']]) {
  if (!(head.headers.get(h) ?? '').includes(want)) problems.push(`security: header ${h} missing "${want}"`);
}
if (head.headers.get('x-powered-by')) problems.push('security: x-powered-by header present');

await owner.ctx.close(); await lestari.ctx.close(); await rina.ctx.close();
await browser.close();

if (problems.length) { console.log(`${problems.length} finding(s):`); for (const p of [...new Set(problems)].slice(0, 120)) console.log(' -', p); process.exit(1); }
console.log(`sweep clean: ${pages} pages x 3 widths x 2 themes, EN/ZH interface text (counter-check ${counter} hits on ID), ${probes} access probes as 3 non-admin users`);
