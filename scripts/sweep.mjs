/**
 * Verification sweep (TASKS H11) against a running production build with the demo data seeded:
 *   DEMO_PASSWORD=... pnpm db:seed && pnpm build && PORT=3111 pnpm start
 *   DEMO_PASSWORD=... node scripts/sweep.mjs [outDir]          (the password is never printed)
 * 1. Layout/a11y: every page x 390/768/1440 x light/dark for owner, manager and staff: horizontal overflow, controls
 *    without an accessible name, fields without a label, duplicate ids, images without alt, console errors.
 *    The checker is self-tested first on a deliberately broken page.
 * 2. EN/ZH: interface text (headings, table heads, buttons, labels, navigation) must not contain Indonesian UI words;
 *    a counter-check proves the detector finds them on the Indonesian pages.
 * 3. Security (HRM-NFR-010/011): the owner stores identity and bank numbers for Rina (staff) through the UI. The raw
 *    HTML (including the RSC payload) of every page reachable by other non-HR users must not contain her identity
 *    numbers, salary, net pay, birth date or address; masked values stay masked until the owner or Rina reveals them;
 *    anonymous requests are redirected to /login.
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
        for (const f of [...found, ...errors.map((e) => `console: ${e}`)]) problems.push(`${who} ${path} ${width} ${theme}: ${f}`);
        if (width === 390 && theme === 'dark') await page.screenshot({ path: `${OUT}/${who}${path.replace(/[/?=&]/g, '_') || '_'}-390-dark.png`, fullPage: true });
      }
    }
    pages++;
  }
}

/** Raw response body as the signed-in browser receives it (HTML document, or the RSC payload with `rsc: 1`). */
const raw = (page, path, rsc = false) => page.evaluate(async (url, rsc) => {
  const res = await fetch(url, { credentials: 'include', headers: rsc ? { rsc: '1' } : {} });
  return `${res.status} ${await res.text()}`;
}, `${BASE}${path}`, rsc);

// --- Real ids from the demo data, and Rina's sensitive values (stored through the UI as the owner).
const owner = await login('rahmat');
const op = owner.page;
await op.goto(`${BASE}/employees?q=Rina+Marlina`, { waitUntil: 'networkidle0' });
const rinaHref = await op.$$eval('main a', (as) => as.find((a) => a.textContent.includes('Rina Marlina') && /^\/employees\/[0-9a-f-]{36}$/.test(a.getAttribute('href')))?.getAttribute('href'));
if (!rinaHref) throw new Error('Rina not found in the employee list');
const SECRET = { nik: '3175098712340001', npwp: '0912345678901234', bpjsKes: '0001987654321', bpjsTk: '19876543210', bankAccount: '8730019926' };
await op.goto(`${BASE}${rinaHref}?reveal=1`, { waitUntil: 'networkidle0' });
await op.waitForFunction(() => { const b = document.querySelector('button[aria-label="Ubah data identitas dan rekening"]'); return b && Object.keys(b).some((k) => k.startsWith('__reactProps')); }, { timeout: 15000 });
await op.click('button[aria-label="Ubah data identitas dan rekening"]');
await op.waitForSelector('[role=dialog] input[name=nik]');
for (const [k, v] of Object.entries(SECRET)) { await op.$eval(`[role=dialog] input[name=${k}]`, (el) => { el.value = ''; }); await op.type(`[role=dialog] input[name=${k}]`, v); }
await op.$eval('[role=dialog] input[name=bankName]', (el) => { el.value = ''; }); await op.type('[role=dialog] input[name=bankName]', 'Bank Sweep');
await op.click('[role=dialog] button[type=submit]');
await op.waitForFunction(() => !document.querySelector('[role=dialog]'), { timeout: 15000 });
const dd = async (label) => op.$$eval('dt', (dts, l) => dts.find((d) => d.textContent.trim() === l)?.nextElementSibling?.textContent.trim() ?? null, label);
await op.goto(`${BASE}${rinaHref}`, { waitUntil: 'networkidle0' });
const salaryText = await dd('Gaji pokok'), birthText = await dd('Tanggal lahir'), address = await dd('Alamat');
if (!salaryText || !birthText || !address) throw new Error('could not read Rina\'s salary, birth date or address as the owner');
await op.goto(`${BASE}/payroll`, { waitUntil: 'networkidle0' });
const periodHref = await op.$$eval('main a', (as) => as.map((a) => a.getAttribute('href')).find((h) => /^\/payroll\/[0-9a-f-]{36}$/.test(h)));
await op.goto(`${BASE}${periodHref}`, { waitUntil: 'networkidle0' });
const slipHref = await op.$$eval('main a', (as) => as.find((a) => a.textContent.includes('Rina Marlina') && a.getAttribute('href')?.startsWith('/payroll/slips/'))?.getAttribute('href'))
  ?? await op.$$eval('main tr', (trs) => trs.find((tr) => tr.textContent.includes('Rina Marlina'))?.querySelector('a[href^="/payroll/slips/"]')?.getAttribute('href'));
if (!periodHref || !slipHref) throw new Error('payroll period or Rina\'s slip not found');
await op.goto(`${BASE}${slipHref}`, { waitUntil: 'networkidle0' });
const netText = await op.$$eval('main *', (els) => {
  const el = els.find((e) => e.children.length === 0 && /^(Gaji bersih|Take home pay|Diterima)/i.test(e.textContent.trim()));
  return el?.parentElement?.textContent.match(/Rp\s?[\d.]+/)?.[0] ?? null;
});
const digits = (s) => s.replace(/\D/g, '');
const SECRETS = [...Object.values(SECRET), salaryText, digits(salaryText), birthText, address, ...(netText ? [netText, digits(netText)] : [])];
const leaks = (body) => SECRETS.filter((s) => s && body.includes(s));
console.log(`security fixtures ready (${SECRETS.length} values, net pay ${netText ? 'found' : 'NOT found'})`);
if (!netText) problems.push('security: net pay of Rina\'s slip not found on the owner view');

// --- Layout / a11y sweep.
const ownerPaths = [
  '/dashboard', '/approvals', '/assistant', '/notifications', '/search?q=rina', '/employees', rinaHref, `${rinaHref}/edit`, '/employees/new', '/me',
  '/attendance', `/attendance?employee=${rinaHref.split('/').pop()}`, '/attendance/corrections', '/attendance/recap', '/attendance/review',
  '/leave', '/leave/balances', '/leave/calendar', '/leave/types', '/org/departments', '/org/positions', '/org/locations', '/org/schedules', '/org/holidays',
  '/payroll', periodHref, slipHref, '/payroll/me', '/documents', '/settings/organization', '/settings/users', '/settings/audit',
];
await sweep('owner', op, owner.errors, ownerPaths);
const lestari = await login('lestari');
await sweep('manager', lestari.page, lestari.errors, ['/dashboard', '/approvals', '/employees', rinaHref, `/attendance?employee=${rinaHref.split('/').pop()}`, '/attendance/recap', '/leave/calendar', '/assistant']);
const rina = await login('rina');
await sweep('staff', rina.page, rina.errors, ['/dashboard', '/me', '/attendance', '/attendance/corrections', '/leave', '/leave/calendar', '/payroll/me', slipHref, '/notifications']);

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

// --- EN / ZH: interface text must not contain Indonesian UI words (record data such as names is excluded).
const INDONESIAN = /\b(Belum|Simpan|Tambah|Ubah|Hapus|Semua|Karyawan|Cuti|Absensi|Gaji|Jabatan|Departemen|Atasan|Diajukan|Disetujui|Ditolak|Dibatalkan|Batal|Pilih|Cari|Tidak|Selesai|Ringkasan|Pengaturan|Pengguna|Kantor|Lokasi|Jadwal|Libur|Terlambat|Hadir|Bulan|Hari|Tanggal|Saldo|Koreksi|Persetujuan|Penggajian|Slip|Potongan|Tunjangan)\b/;
const indonesianHits = (page) => page.evaluate((src) => {
  const re = new RegExp(src);
  const sel = 'h1:not([data-record]), main h2, main h3, th, button, label, legend, nav a, [role=tab], [role=radio], dt, [data-testid=ui]';
  return [...document.querySelectorAll(sel)].map((e) => e.textContent.trim()).filter((s) => s && re.test(s)).slice(0, 5);
}, INDONESIAN.source);
await op.setViewport({ width: 1440, height: 900 });
let counter = 0;
for (const path of ownerPaths.slice(0, 5)) { await op.goto(`${BASE}${path}`, { waitUntil: 'networkidle0' }); counter += (await indonesianHits(op)).length; }
if (counter === 0) problems.push('EN/ZH counter-check: the detector found no Indonesian words on the Indonesian pages');
for (const [who, s, paths] of [['owner', owner, ownerPaths], ['staff', rina, ['/dashboard', '/me', '/attendance', '/leave', '/payroll/me']]]) {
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

// --- Security: other people's sensitive data never reaches non-HR browsers (HTML and RSC payload).
const rinaId = rinaHref.split('/').pop();
const probe = [rinaHref, `${rinaHref}?reveal=1`, `${rinaHref}/edit`, '/employees', '/search?q=Rina', `/attendance?employee=${rinaId}`, '/attendance/recap', '/payroll', periodHref, slipHref,
  '/dashboard', '/approvals', '/leave/calendar', '/leave/balances', '/settings/audit', '/settings/users', `/documents?employee=${rinaId}`];
let probes = 0;
for (const user of ['lestari', 'hendra', 'agus']) {
  const s = user === 'lestari' ? lestari : await login(user);
  for (const path of probe) for (const rsc of [false, true]) {
    const body = await raw(s.page, path, rsc); probes++;
    for (const l of leaks(body)) problems.push(`security: ${user} ${path}${rsc ? ' (rsc)' : ''} contains a sensitive value of Rina (${l.length} chars)`);
  }
  if (user !== 'lestari') await s.ctx.close();
}
// Masked until revealed, for the owner and for Rina herself (positive controls prove the probe sees the values).
for (const [who, page, path] of [['owner', op, rinaHref], ['rina', rina.page, '/me']]) {
  const hidden = await raw(page, path), shown = await raw(page, `${path}?reveal=1`);
  if (hidden.includes(SECRET.nik) || hidden.includes(SECRET.bankAccount)) problems.push(`security: ${who} ${path} shows identity numbers before reveal`);
  if (!shown.includes(SECRET.nik) || !shown.includes(SECRET.bankAccount)) problems.push(`security: ${who} ${path}?reveal=1 does not show the identity numbers (probe broken?)`);
}
if (!netText || !(await raw(rina.page, slipHref)).includes(netText)) problems.push('security: Rina cannot read her own slip (probe broken?)');
// Anonymous requests.
for (const path of [rinaHref, slipHref, '/payroll', '/api/anything']) {
  const res = await fetch(`${BASE}${path}`, { redirect: 'manual' });
  const loc = res.headers.get('location') ?? '';
  if (!(res.status >= 300 && res.status < 400 && loc.includes('/login'))) problems.push(`security: anonymous ${path} -> ${res.status} ${loc}`);
}
const head = await fetch(`${BASE}/login`);
for (const [h, want] of [['content-security-policy', "frame-ancestors 'none'"], ['x-frame-options', 'DENY'], ['x-content-type-options', 'nosniff'], ['permissions-policy', 'geolocation=(self)'], ['referrer-policy', 'strict-origin-when-cross-origin']]) {
  if (!(head.headers.get(h) ?? '').includes(want)) problems.push(`security: header ${h} missing "${want}"`);
}
if (head.headers.get('x-powered-by')) problems.push('security: x-powered-by header present');

await owner.ctx.close(); await lestari.ctx.close(); await rina.ctx.close();
await browser.close();

if (problems.length) { console.log(`${problems.length} finding(s):`); for (const p of [...new Set(problems)].slice(0, 100)) console.log(' -', p); process.exit(1); }
console.log(`sweep clean: ${pages} pages x 3 widths x 2 themes, EN/ZH interface text (counter-check ${counter} hits on ID), ${probes} security probes as 3 non-HR users`);
