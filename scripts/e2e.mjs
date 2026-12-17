/**
 * Browser E2E smoke for HebatAI Documents (auth, shell, responsive, dark mode).
 *   pnpm build && PORT=3111 pnpm start   # in another terminal
 *   CHROME=/usr/bin/google-chrome node scripts/e2e.mjs [screenshotDir]
 * Uses throwaway accounts (e2e-<timestamp>@example.test) in the configured database.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3111', OUT = process.argv[2] ?? '.e2e-shots';
mkdirSync(OUT, { recursive: true });
const email = `e2e-${Date.now()}@example.test`, pw = 'e2e-password-123';
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage(); await page.setViewport({ width: 1440, height: 900 });
let failures = 0;
const step = async (name, fn) => { try { await fn(); console.log('OK  ', name); } catch (e) { failures++; console.log('FAIL', name, '-', e.message); await page.screenshot({ path: `${OUT}/fail-${name}.png` }); } };
await step('login page renders', async () => { await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' }); await page.screenshot({ path: `${OUT}/login-desktop.png` }); });
await step('register validation errors', async () => {
  await page.goto(`${BASE}/register`, { waitUntil: 'networkidle0' });
  await page.click('button[type=submit]'); await page.waitForSelector('[aria-invalid=true]', { timeout: 8000 });
});
await step('register -> dashboard', async () => {
  await page.type('input[name=organization]', 'PT Uji Coba'); await page.type('input[name=name]', 'Dewi Lestari');
  await page.type('input[name=email]', email); await page.type('input[name=password]', pw);
  await page.click('button[type=submit]');
  await page.waitForFunction(() => location.pathname === '/dashboard', { timeout: 15000 });
  await page.screenshot({ path: `${OUT}/dashboard-desktop.png` });
});
await step('session cookie is httpOnly + SameSite=Lax', async () => {
  const c = (await page.cookies()).find((x) => x.name === 'dms_session'); if (!c || !c.httpOnly || c.sameSite !== 'Lax') throw new Error(JSON.stringify({ httpOnly: c?.httpOnly, sameSite: c?.sameSite }));
});
await step('logout -> login', async () => {
  await page.click('[aria-label="Menu pengguna"]'); await page.waitForSelector('[role=menuitem]');
  const items = await page.$$('[role=menuitem]'); await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), items[items.length - 1].click()]);
  if (!page.url().endsWith('/login')) throw new Error('at ' + page.url());
});
await step('wrong password shows error', async () => {
  await page.type('input[name=email]', email); await page.type('input[name=password]', 'wrong-password');
  await page.click('button[type=submit]'); await page.waitForSelector('[role=alert]', { timeout: 8000 });
});
await step('login -> dashboard', async () => {
  const em = await page.$eval('input[name=email]', (el) => el.value); if (em !== email) throw new Error('email not preserved: ' + em); await page.type('input[name=password]', pw);
  await page.click('button[type=submit]');
  await page.waitForFunction(() => location.pathname === '/dashboard', { timeout: 15000 });
});

// Domain steps are added per module (TASKS.md D-series).
const fill = async (sel, value) => { await page.$eval(sel, (el) => { el.value = ''; }); await page.type(sel, value); };
const openDialog = async (label) => {
  await page.waitForFunction((l) => [...document.querySelectorAll('main button')].some((b) => b.textContent.includes(l) && Object.keys(b).some((k) => k.startsWith('__reactProps'))), { timeout: 15000 }, label);
  await page.$$eval('main button', (bs, l) => bs.find((b) => b.textContent.includes(l)).click(), label);
  await page.waitForSelector('[role=dialog] form');
};
const submitDialog = async () => page.click('[role=dialog] button[type=submit]');
const waitText = (p, text, timeout = 15000) => p.waitForFunction((x) => document.querySelector('main')?.innerText.includes(x), { timeout }, text);
const waitHydrated = (p, sel) => p.waitForFunction((s) => { const el = document.querySelector(s); return el && Object.keys(el).some((k) => k.startsWith('__reactProps')); }, { timeout: 15000 }, sel);
await step('i18n: language switcher (English, 中文, back to Indonesian)', async () => {
  await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' });
  const pick = async (l) => {
    await page.waitForSelector('[data-testid=locale-switcher]:not([disabled])');
    await page.click('[data-testid=locale-switcher]'); await page.waitForSelector(`[data-locale=${l}]`); await page.click(`[data-locale=${l}]`);
  };
  await pick('en');
  await page.waitForFunction(() => document.documentElement.lang === 'en' && document.body.innerText.includes('No documents yet') && document.body.innerText.includes('Document categories'), { timeout: 15000 });
  await page.screenshot({ path: `${OUT}/i18n-en.png` });
  await pick('zh');
  await page.waitForFunction(() => document.documentElement.lang === 'zh-CN' && document.body.innerText.includes('暂无文档') && document.body.innerText.includes('文档类别'), { timeout: 15000 });
  await page.screenshot({ path: `${OUT}/i18n-zh.png` });
  await pick('id');
  await page.waitForFunction(() => document.documentElement.lang === 'id' && document.body.innerText.includes('Belum ada dokumen'), { timeout: 15000 });
});
const staffEmail = `e2e-staff-${Date.now()}@example.test`; let tempPw = '';
await step('users: owner adds a staff user; temp password shown once', async () => {
  await page.goto(`${BASE}/settings/users`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.innerText.includes('pengguna aktif'), { timeout: 15000 });
  await openDialog('Tambah pengguna');
  await page.type('[role=dialog] input[name=name]', 'Andi Saputra'); await page.type('[role=dialog] input[name=email]', staffEmail);
  await submitDialog();
  await page.waitForSelector('[data-testid=temp-password]', { timeout: 15000 });
  tempPw = await page.$eval('[data-testid=temp-password]', (el) => el.textContent.trim());
  if (!/^[A-Za-z0-9]{12}$/.test(tempPw)) throw new Error('unexpected temp password format');
  await page.$$eval('[role=dialog] button', (bs) => bs.find((b) => b.textContent.trim() === 'Selesai').click());
  await page.waitForFunction((e) => !document.querySelector('[role=dialog]') && document.body.innerText.includes(e) && document.body.innerText.includes('Menunggu ganti password'), { timeout: 15000 }, staffEmail);
  await page.screenshot({ path: `${OUT}/users.png` });
});
await step('users: new staff must change password, then has no admin menus or pages', async () => {
  const ctx2 = await browser.createBrowserContext(); const p2 = await ctx2.newPage(); await p2.setViewport({ width: 1440, height: 900 });
  try {
    await p2.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
    await p2.type('input[name=email]', staffEmail); await p2.type('input[name=password]', tempPw); await p2.click('button[type=submit]');
    await p2.waitForFunction(() => location.pathname === '/change-password', { timeout: 15000 });
    await p2.goto(`${BASE}/settings/audit`, { waitUntil: 'load' }); // still forced back
    await p2.waitForFunction(() => location.pathname === '/change-password', { timeout: 15000 });
    await p2.type('input[name=current]', tempPw); await p2.type('input[name=next]', 'staff-password-456'); await p2.type('input[name=confirm]', 'staff-password-456');
    await p2.click('button[type=submit]');
    await p2.waitForFunction(() => location.pathname === '/dashboard' && document.body.innerText.includes('Belum ada dokumen'), { timeout: 15000 });
    const nav = await p2.evaluate(() => [...document.querySelectorAll('nav a')].map((a) => a.getAttribute('href')));
    if (nav.some((h) => h.startsWith('/settings') || h.startsWith('/org'))) throw new Error('admin nav visible to staff: ' + nav.join(','));
    for (const path of ['/settings/users', '/settings/audit', '/settings/organization', '/org/departments', '/org/categories']) {
      await p2.goto(`${BASE}${path}`, { waitUntil: 'load' });
      await p2.waitForFunction(() => document.body.innerText.includes('Akses terbatas'), { timeout: 15000 });
    }
  } finally { await ctx2.close(); }
});
await step('users: owner deactivates the staff user', async () => {
  await page.goto(`${BASE}/settings/users`, { waitUntil: 'load' });
  await waitHydrated(page, '[aria-label="Aksi untuk Andi Saputra"]');
  await page.click('[aria-label="Aksi untuk Andi Saputra"]');
  await page.waitForSelector('[role=menuitem]');
  await page.$$eval('[role=menuitem]', (items) => items.find((i) => i.textContent.includes('Nonaktifkan')).click());
  await page.waitForFunction(() => document.querySelector('[role=dialog]')?.textContent.includes('Nonaktifkan Andi Saputra'), { timeout: 5000 });
  await page.$$eval('[role=dialog] button', (bs) => bs.find((b) => b.textContent.trim() === 'Nonaktifkan').click());
  await page.waitForFunction(() => document.body.innerText.includes('Andi Saputra dinonaktifkan') && document.body.innerText.includes('Nonaktif'), { timeout: 15000 });
});
await step('org (D0): department, default + new category, duplicate rejected, settings saved and audited', async () => {
  const closesWith = async (text) => { await submitDialog(); await page.waitForFunction((x) => !document.querySelector('[role=dialog]') && document.querySelector('main')?.innerText.includes(x), { timeout: 15000 }, text); };
  await page.goto(`${BASE}/org/departments`, { waitUntil: 'load' });
  await openDialog('Departemen baru'); await page.type('[role=dialog] input[name=name]', 'Gudang'); await closesWith('Gudang');
  await openDialog('Departemen baru'); await page.type('[role=dialog] input[name=name]', 'gudang'); await submitDialog();
  await page.waitForFunction(() => document.querySelector('[role=dialog] [role=alert]')?.textContent.includes('sudah dipakai'), { timeout: 15000 }); await page.keyboard.press('Escape');
  await page.goto(`${BASE}/org/categories`, { waitUntil: 'load' });
  await waitText(page, 'KTR'); await waitText(page, 'Izin & Legal');
  await openDialog('Kategori baru'); await page.type('[role=dialog] input[name=code]', 'x'); await page.type('[role=dialog] input[name=name]', 'Berita acara'); await submitDialog();
  await page.waitForFunction(() => document.querySelector('[role=dialog]')?.innerText.includes('Kode 2–6 huruf besar'), { timeout: 15000 });
  await fill('[role=dialog] input[name=code]', 'BA'); await closesWith('Berita acara');
  await page.screenshot({ path: `${OUT}/org-categories.png`, fullPage: true });
  await page.goto(`${BASE}/settings/organization`, { waitUntil: 'load' }); await waitHydrated(page, 'main button[type=submit]');
  await fill('main input[name=maxFileMb]', '200'); await page.click('main button[type=submit]');
  await page.waitForFunction(() => document.querySelector('main [aria-invalid=true]'), { timeout: 15000 });
  await fill('main input[name=maxFileMb]', '30'); await page.click('main button[type=submit]');
  await page.waitForFunction(() => document.body.innerText.includes('Pengaturan disimpan'), { timeout: 15000 });
  await page.reload({ waitUntil: 'load' }); if ((await page.$eval('main input[name=maxFileMb]', (el) => el.value)) !== '30') throw new Error('setting not saved');
  await page.goto(`${BASE}/settings/audit`, { waitUntil: 'load' });
  await waitText(page, 'Berita acara'); await waitText(page, 'Gudang');
  await page.screenshot({ path: `${OUT}/audit.png`, fullPage: true });
});
const openFolder = async (p, name) => {
  await p.waitForFunction((n) => [...document.querySelectorAll('main a[href^="/folders/"]')].some((a) => a.textContent.trim() === n || a.textContent.trim().startsWith(n)), { timeout: 15000 }, name);
  await Promise.all([p.waitForNavigation({ waitUntil: 'load' }), p.$$eval('main a[href^="/folders/"]', (as, n) => as.find((a) => a.textContent.trim() === n || a.textContent.trim().startsWith(n)).click(), name)]);
};
const mgrEmail = `e2e-mgr-${Date.now()}@example.test`; let mgrPw = '';
await step('users (D1): a manager needs a department; department column, filter and audit', async () => {
  await page.goto(`${BASE}/settings/users`, { waitUntil: 'load' });
  await openDialog('Tambah pengguna');
  await page.type('[role=dialog] input[name=name]', 'Budi Hartono'); await page.type('[role=dialog] input[name=email]', mgrEmail);
  await page.select('[role=dialog] select[name=role]', 'manager'); await submitDialog();
  await page.waitForFunction(() => document.querySelector('[role=dialog]')?.innerText.includes('Manajer harus punya departemen'), { timeout: 15000 });
  const gudang = await page.$eval('[role=dialog] select[name=departmentId]', (s) => [...s.options].find((o) => o.textContent === 'Gudang')?.value);
  await page.select('[role=dialog] select[name=departmentId]', gudang); await submitDialog();
  await page.waitForSelector('[data-testid=temp-password]', { timeout: 15000 });
  mgrPw = await page.$eval('[data-testid=temp-password]', (el) => el.textContent.trim());
  await page.$$eval('[role=dialog] button', (bs) => bs.find((b) => b.textContent.trim() === 'Selesai').click());
  await page.waitForFunction(() => !document.querySelector('[role=dialog]') && [...document.querySelectorAll('main tbody tr')].some((tr) => tr.innerText.includes('Budi Hartono') && tr.innerText.includes('Manajer') && tr.querySelector('[data-testid=user-department]')?.textContent === 'Gudang'), { timeout: 15000 });
  await page.screenshot({ path: `${OUT}/users-departments.png` });
  await page.select('main select[name=department]', gudang);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('main form[role=search] button[type=submit]')]);
  await page.waitForFunction(() => { const trs = [...document.querySelectorAll('main tbody tr')]; return trs.length === 1 && trs[0].innerText.includes('Budi Hartono'); }, { timeout: 15000 });
  await page.goto(`${BASE}/settings/audit`, { waitUntil: 'load' });
  await page.waitForFunction(() => [...document.querySelectorAll('main tbody tr')].some((tr) => tr.innerText.includes('Budi Hartono') && tr.innerText.includes('Gudang')), { timeout: 15000 });
});
await step('folders (D2): tree, owning department, grants, a manager sees only what the policy allows', async () => {
  const createFolder = async (button, name, dept) => {
    await openDialog(button); await page.type('[role=dialog] input[name=name]', name);
    if (dept) await page.select('[role=dialog] select[name=departmentId]', await page.$eval('[role=dialog] select[name=departmentId]', (s, d) => [...s.options].find((o) => o.textContent === d).value, dept));
    await submitDialog(); await page.waitForFunction(() => !document.querySelector('[role=dialog]'), { timeout: 15000 });
  };
  await page.goto(`${BASE}/folders`, { waitUntil: 'load' });
  await waitText(page, 'Belum ada folder');
  await createFolder('Folder baru', 'Gudang', 'Gudang');
  await createFolder('Folder baru', 'Keuangan');
  await openFolder(page, 'Gudang');
  await waitText(page, 'Departemen pemilik: Gudang');
  await createFolder('Subfolder baru', 'SOP');
  await page.waitForFunction(() => document.querySelector('[data-testid=subfolders]')?.innerText.includes('SOP'), { timeout: 15000 });
  await page.goto(`${BASE}/folders`, { waitUntil: 'load' }); await openFolder(page, 'Keuangan');
  await openDialog('Beri akses');
  await page.select('[role=dialog] select[name=principal]', await page.$eval('[role=dialog] select[name=principal]', (s) => [...s.options].find((o) => o.textContent === 'Budi Hartono').value));
  await submitDialog();
  await page.waitForFunction(() => !document.querySelector('[role=dialog]') && document.querySelector('[data-testid=grant-row]')?.innerText.includes('Budi Hartono'), { timeout: 15000 });
  await page.screenshot({ path: `${OUT}/folder-access.png`, fullPage: true });
  const ctx2 = await browser.createBrowserContext(); const p2 = await ctx2.newPage(); await p2.setViewport({ width: 1440, height: 900 });
  try {
    await p2.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
    await p2.type('input[name=email]', mgrEmail); await p2.type('input[name=password]', mgrPw); await p2.click('button[type=submit]');
    await p2.waitForFunction(() => location.pathname === '/change-password', { timeout: 15000 });
    await p2.type('input[name=current]', mgrPw); await p2.type('input[name=next]', 'budi-password-456'); await p2.type('input[name=confirm]', 'budi-password-456');
    await p2.click('button[type=submit]'); await p2.waitForFunction(() => location.pathname === '/dashboard', { timeout: 15000 });
    await p2.goto(`${BASE}/folders`, { waitUntil: 'load' });
    const tree = await p2.$eval('[data-testid=folder-tree]', (n) => n.innerText);
    if (!tree.includes('Gudang') || !tree.includes('SOP') || !tree.includes('Keuangan')) throw new Error('manager tree: ' + tree);
    if (await p2.evaluate(() => [...document.querySelectorAll('main button')].some((b) => b.textContent.includes('Folder baru')))) throw new Error('manager can create a root folder');
    await openFolder(p2, 'Keuangan');
    await p2.waitForFunction(() => document.querySelector('[data-testid=folder-level]')?.textContent.includes('Lihat') && !document.querySelector('[data-testid=folder-access]'), { timeout: 15000 });
    if (await p2.evaluate(() => [...document.querySelectorAll('main button')].some((b) => /Subfolder baru|Pindahkan|Ubah/.test(b.textContent)))) throw new Error('manage actions shown with view access');
    await p2.goto(`${BASE}/folders`, { waitUntil: 'load' }); await openFolder(p2, 'Gudang');
    await p2.waitForFunction(() => document.querySelector('[data-testid=folder-level]')?.textContent.includes('Kelola'), { timeout: 15000 });
    if (await p2.evaluate(() => [...document.querySelectorAll('main button')].some((b) => /Pindahkan|Hapus/.test(b.textContent)))) throw new Error('manager may move or delete a root folder');
    await p2.screenshot({ path: `${OUT}/folder-manager.png`, fullPage: true });
  } catch (e) { await p2.screenshot({ path: `${OUT}/fail-folders-manager.png` }); throw e; } finally { await ctx2.close(); }
  await page.goto(`${BASE}/settings/audit?entity=folder`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Budi Hartono') && document.querySelector('main')?.innerText.includes('di Gudang'), { timeout: 15000 });
});
const d3 = { url: '', number: '' };
await step('documents (D3): upload with progress, numbered draft, preview, download; a reader cannot see the draft', async () => {
  const { samplePdf } = await import('./sample-files.ts');
  const pdfPath = path.resolve(OUT, 'SOP_Kas_Kecil.pdf');
  writeFileSync(pdfPath, samplePdf('SOP Kas Kecil', ['Pengeluaran kas kecil maksimal Rp 1.000.000 per transaksi dan wajib disertai bukti.']));
  await page.goto(`${BASE}/folders`, { waitUntil: 'load' });
  await openFolder(page, 'Keuangan');
  await page.waitForFunction(() => [...document.querySelectorAll('main a')].some((a) => a.textContent.includes('Unggah dokumen')), { timeout: 15000 });
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.$$eval('main a', (as) => as.find((a) => a.textContent.includes('Unggah dokumen')).click())]);
  await waitHydrated(page, '[data-testid=file-input]');
  await (await page.$('[data-testid=file-input]')).uploadFile(pdfPath);
  await page.waitForSelector('[data-testid=upload-done]', { timeout: 30000 });
  if ((await page.$eval('main input[name=title]', (el) => el.value)) !== 'SOP Kas Kecil') throw new Error('title not prefilled from the file name');
  await page.click('main button[type=submit]');
  await page.waitForFunction(() => document.querySelector('main [aria-invalid=true]'), { timeout: 15000 }); // no category yet
  await page.select('main select[name=categoryId]', await page.$eval('main select[name=categoryId]', (s) => [...s.options].find((o) => o.textContent.includes('Berita acara')).value));
  await fill('main input[name=tags]', 'kas, keuangan');
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('main button[type=submit]')]);
  await page.waitForFunction(() => document.body.innerText.includes('Dokumen diunggah sebagai draf'), { timeout: 15000 }); // toast
  const number = await page.$eval('[data-testid=document-number]', (el) => el.textContent);
  if (!/^BA-\d{4}-0001$/.test(number)) throw new Error('number ' + number);
  if ((await page.$eval('[data-testid=document-status]', (el) => el.textContent)) !== 'Draf') throw new Error('status is not Draf');
  await page.waitForSelector('[data-testid=preview-frame]');
  if ((await page.$$('[data-testid=version-row]')).length !== 1) throw new Error('expected one version');
  const docUrl = page.url().split('?')[0]; d3.url = docUrl; d3.number = number;
  const href = await page.$eval('[data-testid=download-current]', (a) => a.getAttribute('href'));
  const got = await page.evaluate(async (h) => Promise.all(['download', 'view'].map(async (m) => { const r = await fetch(h.replace(/mode=\w+/, `mode=${m}`)); return [r.status, r.headers.get('content-type'), r.headers.get('content-disposition'), (await r.arrayBuffer()).byteLength]; })), href);
  if (got[0][0] !== 200 || !got[0][1].includes('application/pdf') || !got[0][2].startsWith('attachment') || got[0][3] < 500) throw new Error('download: ' + JSON.stringify(got[0]));
  if (got[1][0] !== 200 || !got[1][2].startsWith('inline')) throw new Error('view: ' + JSON.stringify(got[1]));
  await page.screenshot({ path: `${OUT}/document-draft.png`, fullPage: true });
  await page.goBack({ waitUntil: 'load' }); await page.goto(`${BASE}/folders`, { waitUntil: 'load' });
  await openFolder(page, 'Keuangan');
  await page.waitForFunction((n) => document.querySelector('[data-testid=document-row]')?.innerText.includes(n), { timeout: 15000 }, number);
  // Budi Hartono (manager) only has Lihat on Keuangan: a draft-only document is invisible to him, by list, page and file.
  const ctx2 = await browser.createBrowserContext(); const p2 = await ctx2.newPage(); await p2.setViewport({ width: 1440, height: 900 });
  try {
    await p2.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
    await p2.type('input[name=email]', mgrEmail); await p2.type('input[name=password]', 'budi-password-456'); await p2.click('button[type=submit]');
    await p2.waitForFunction(() => location.pathname === '/dashboard', { timeout: 15000 });
    await p2.goto(`${BASE}/folders`, { waitUntil: 'load' });
    await openFolder(p2, 'Keuangan');
    if (await p2.$('[data-testid=document-row]')) throw new Error('reader sees a draft in the list');
    if (await p2.evaluate(() => [...document.querySelectorAll('main a')].some((a) => a.textContent.includes('Unggah dokumen')))) throw new Error('reader may upload');
    await p2.goto(docUrl, { waitUntil: 'load' }); // streamed page: the not-found UI, not an HTTP 404
    await p2.waitForFunction(() => document.querySelector('main')?.innerText.includes('Data tidak ditemukan') && !document.querySelector('[data-testid=document-number]'), { timeout: 15000 });
    const file = await p2.evaluate(async (h) => (await fetch(h)).status, href);
    if (file !== 404) throw new Error('reader downloaded the draft: ' + file);
  } catch (e) { await p2.screenshot({ path: `${OUT}/fail-documents-reader.png` }); throw e; } finally { await ctx2.close(); }
  await page.goto(`${BASE}/settings/audit`, { waitUntil: 'load' });
  await page.waitForFunction((n) => (document.querySelector('main')?.innerText.match(new RegExp(n, 'g')) ?? []).length >= 3, { timeout: 15000 }, number); // upload, download, view
});
// Budi Hartono (manager) reviews from his own browser session (DMS-FR-011). He needs Kelola on Keuangan for that.
let budi = null;
async function budiPage() {
  if (budi) return budi;
  const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1440, height: 900 });
  await p.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
  await p.type('input[name=email]', mgrEmail); await p.type('input[name=password]', 'budi-password-456'); await p.click('button[type=submit]');
  await p.waitForFunction(() => location.pathname === '/dashboard', { timeout: 15000 });
  budi = p; return p;
}
const dialogSelect = async (p, name, text) => p.select(`[role=dialog] select[name=${name}]`, await p.$eval(`[role=dialog] select[name=${name}]`, (s, x) => [...s.options].find((o) => o.textContent === x).value, text));
/** Dewi submits the open version to Budi; Budi finds it in "Tinjauan saya" (nav badge) and decides it. */
async function submitToBudi(versionNo) {
  await page.goto(d3.url, { waitUntil: 'load' });
  await waitHydrated(page, '[data-testid=submit-review]'); await page.click('[data-testid=submit-review]');
  await page.waitForSelector('[role=dialog] select[name=reviewerId]'); await dialogSelect(page, 'reviewerId', 'Budi Hartono'); await submitDialog();
  await page.waitForFunction((v) => !document.querySelector('[role=dialog]') && document.querySelector('[data-testid=review-panel]')?.innerText.includes(`Versi ${v} menunggu tinjauan Budi Hartono`), { timeout: 15000 }, versionNo);
  const p = await budiPage();
  await p.goto(`${BASE}/reviews`, { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('[data-testid="badge-/reviews"]')?.textContent.startsWith('1'), { timeout: 15000 });
  await Promise.all([p.waitForNavigation({ waitUntil: 'load' }), p.click('[data-testid=review-row] a')]);
  await p.waitForFunction((v) => document.querySelector('[data-testid=review-panel]')?.innerText.includes(`Versi ${v} menunggu keputusan Anda`) && document.querySelector('main')?.innerText.includes(`Pratinjau versi ${v}\n`), { timeout: 15000 }, versionNo);
  return p;
}
async function reviewAndApprove(versionNo) {
  const p = await submitToBudi(versionNo);
  await waitHydrated(p, '[data-testid=approve-version]'); await p.click('[data-testid=approve-version]');
  await p.waitForSelector('[role=dialog] form'); await p.click('[role=dialog] button[type=submit]');
  await p.waitForFunction(() => !document.querySelector('[role=dialog]') && !document.querySelector('[data-testid=review-panel]') && document.querySelector('[data-testid=document-status]')?.textContent === 'Berlaku', { timeout: 15000 });
}
await step('reviews (D5): the owner gives Budi Kelola on Keuangan so he can review there', async () => {
  await page.goto(`${BASE}/folders`, { waitUntil: 'load' }); await openFolder(page, 'Keuangan');
  await waitHydrated(page, 'button[aria-label="Aksi akses Budi Hartono"]'); await page.click('button[aria-label="Aksi akses Budi Hartono"]');
  await page.waitForSelector('[role=menuitem]');
  await page.$$eval('[role=menuitem]', (items) => items.find((i) => i.textContent.trim() === 'Kelola').click());
  await page.waitForFunction(() => document.querySelector('[data-testid=grant-row]')?.innerText.includes('Kelola'), { timeout: 15000 });
});
await step('versions (D4): metadata edit, new version with a required note, compare, restore and discard', async () => {
  const { samplePdf } = await import('./sample-files.ts');
  const rows = () => page.$$eval('[data-testid=version-row]', (trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, ' ')));
  await page.goto(d3.url, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid=open-version-note]'); // version 1 is still a draft: no new version yet
  if (await page.evaluate(() => [...document.querySelectorAll('main a')].some((a) => a.textContent.includes('Unggah versi baru')))) throw new Error('new version offered while a draft is open');
  await reviewAndApprove(1);
  await page.goto(d3.url, { waitUntil: 'load' });
  await waitText(page, 'Berlaku');
  // Metadata: version 1 is decided, so its recorded metadata stays; the next version records the new title.
  await openDialog('Ubah');
  await fill('[role=dialog] input[name=title]', 'SOP Kas Kecil 2027'); await page.$eval('[role=dialog] input[name=expiryDate]', (el) => { el.value = '2027-12-31'; });
  await submitDialog();
  await page.waitForFunction(() => !document.querySelector('[role=dialog]') && document.querySelector('main h1')?.textContent === 'SOP Kas Kecil 2027', { timeout: 15000 });
  // New version: the change note is required.
  await page.waitForFunction(() => [...document.querySelectorAll('main a')].some((a) => a.textContent.includes('Unggah versi baru')), { timeout: 15000 });
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.$$eval('main a', (as) => as.find((a) => a.textContent.includes('Unggah versi baru')).click())]);
  const v2Path = path.resolve(OUT, 'SOP_Kas_Kecil_v2.pdf');
  writeFileSync(v2Path, samplePdf('SOP Kas Kecil', ['Pengeluaran kas kecil maksimal Rp 1.000.000 per transaksi dan wajib disertai bukti.', 'Bukti disimpan bagian keuangan selama lima tahun.']));
  await waitHydrated(page, '[data-testid=file-input]');
  await (await page.$('[data-testid=file-input]')).uploadFile(v2Path);
  await page.waitForSelector('[data-testid=upload-done]', { timeout: 30000 });
  await page.click('main button[type=submit]');
  await page.waitForFunction(() => document.querySelector('main [aria-invalid=true]'), { timeout: 15000 });
  await page.type('main textarea[name=changeNote]', 'Tambah aturan penyimpanan bukti');
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('main button[type=submit]')]);
  await page.waitForFunction(() => document.body.innerText.includes('Versi baru disimpan sebagai draf'), { timeout: 15000 });
  let r = await rows();
  if (r.length !== 2 || !r[0].startsWith('v2') || !r[0].includes('Tambah aturan penyimpanan bukti') || !r[0].includes('Draf')) throw new Error('history: ' + r.join(' | '));
  // Compare v1 -> v2: the title change and the added line.
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('[data-testid=compare-versions]')]);
  await page.waitForFunction(() => document.querySelector('[data-testid=metadata-changes]')?.innerText.includes('SOP Kas Kecil 2027')
    && [...document.querySelectorAll('[data-testid=text-diff] tr[data-diff=add]')].some((tr) => tr.innerText.includes('lima tahun')), { timeout: 15000 });
  await page.screenshot({ path: `${OUT}/versions-compare.png`, fullPage: true });
  // Restore v1 as v3 once v2 is in force, then discard that draft again.
  await reviewAndApprove(2);
  await page.goto(d3.url, { waitUntil: 'load' });
  await waitHydrated(page, '[data-testid=restore-version]');
  await page.click('[data-testid=restore-version]');
  await page.waitForSelector('[role=dialog] textarea[name=changeNote]');
  if ((await page.$eval('[role=dialog] textarea[name=changeNote]', (el) => el.value)) !== 'Dipulihkan dari versi 1') throw new Error('restore note not prefilled');
  await submitDialog();
  await page.waitForFunction(() => !document.querySelector('[role=dialog]') && document.querySelectorAll('[data-testid=version-row]').length === 3, { timeout: 15000 });
  r = await rows();
  if (!r[0].startsWith('v3') || !r[0].includes('Dipulihkan dari versi 1') || !r[1].includes('Berlaku') || !r[2].includes('Digantikan')) throw new Error('after restore: ' + r.join(' | '));
  await page.screenshot({ path: `${OUT}/versions-history.png`, fullPage: true });
  await waitHydrated(page, '[data-testid=discard-draft]');
  await page.click('[data-testid=discard-draft]');
  await page.waitForSelector('[role=alertdialog]');
  await page.$$eval('[role=alertdialog] button', (bs) => bs.find((b) => b.textContent.includes('Buang draf')).click());
  await page.waitForFunction(() => !document.querySelector('[role=alertdialog]') && document.querySelectorAll('[data-testid=version-row]').length === 2, { timeout: 15000 });
  await page.goto(`${BASE}/settings/audit?entity=document`, { waitUntil: 'load' });
  for (const x of ['membandingkan versi', 'memulihkan versi', 'menghapus draf', 'mengunggah versi', 'Judul, Tanggal kedaluwarsa']) await waitText(page, x);
});
await step('reviews (D5): reject with a required reason, the uploader is notified, follow, audit', async () => {
  // Restore v1 again as v3, submit it to Budi; he rejects it (a reason is required) and follows the document.
  await page.goto(d3.url, { waitUntil: 'load' });
  await waitHydrated(page, '[data-testid=restore-version]'); await page.click('[data-testid=restore-version]');
  await page.waitForSelector('[role=dialog] textarea[name=changeNote]'); await submitDialog();
  await page.waitForFunction(() => !document.querySelector('[role=dialog]') && document.querySelectorAll('[data-testid=version-row]').length === 3, { timeout: 15000 });
  const p = await submitToBudi(3);
  await waitHydrated(p, '[data-testid=reject-version]'); await p.click('[data-testid=reject-version]');
  await p.waitForSelector('[role=dialog] textarea[name=reason]'); await p.click('[role=dialog] button[type=submit]');
  await p.waitForFunction(() => document.querySelector('[role=dialog] [aria-invalid=true]'), { timeout: 15000 });
  await p.type('[role=dialog] textarea[name=reason]', 'Pakai versi 2 yang sudah memuat aturan bukti');
  await p.click('[role=dialog] button[type=submit]');
  await p.waitForFunction(() => !document.querySelector('[role=dialog]') && document.querySelector('[data-testid=decision-note]')?.innerText.includes('Ditolak oleh Budi Hartono: Pakai versi 2'), { timeout: 15000 });
  if (await p.$('[data-testid="badge-/reviews"]')) throw new Error('review badge still shown');
  await waitHydrated(p, '[data-testid=follow-document]'); await p.click('[data-testid=follow-document]');
  await p.waitForFunction(() => document.querySelector('[data-testid=follow-document]')?.getAttribute('aria-pressed') === 'true', { timeout: 15000 });
  await p.screenshot({ path: `${OUT}/review-rejected.png`, fullPage: true });
  // Dewi: notification with the reason; the version in force is still v2.
  await page.goto(`${BASE}/notifications`, { waitUntil: 'load' });
  await waitText(page, 'Budi Hartono menolak versi 3'); await waitText(page, 'Pakai versi 2 yang sudah memuat aturan bukti'); await waitText(page, 'Budi Hartono menyetujui versi 2');
  await page.goto(d3.url, { waitUntil: 'load' });
  if ((await page.$eval('[data-testid=document-status]', (el) => el.textContent)) !== 'Berlaku') throw new Error('document no longer effective');
  await page.goto(`${BASE}/settings/audit?entity=document`, { waitUntil: 'load' });
  for (const x of ['mengajukan', 'menyetujui', 'menolak', 'Peninjau: Budi Hartono']) await waitText(page, x);
  await budi.browserContext().close(); budi = null;
});
await step('search (D6): header search for documents and folders, full-text snippet, list filters', async () => {
  await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' });
  await page.type('[data-testid=header-search]', 'keuangan'); await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.keyboard.press('Enter')]);
  await page.waitForFunction((n) => document.querySelector('[data-testid=search-documents]')?.innerText.includes(n)
    && document.querySelector('[data-testid=search-folders]')?.innerText.includes('Keuangan'), { timeout: 15000 }, d3.number);
  // Content of the version in force (v2), stemmed: "simpan" finds "disimpan"; the match is highlighted.
  await page.goto(`${BASE}/search?q=${encodeURIComponent('simpan bukti')}`, { waitUntil: 'load' });
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=search-documents] mark')].some((m) => /bukti/i.test(m.textContent)), { timeout: 15000 });
  await page.screenshot({ path: `${OUT}/search.png`, fullPage: true });
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.$$eval('main a', (as) => as.find((a) => a.textContent.includes('Lihat semua dan saring')).click())]);
  await page.waitForSelector('[data-testid=search-row] [data-testid=search-snippet] mark');
  // Filters: status and category keep the document; "Ditolak" hides it; a nonsense word shows the empty state.
  await page.goto(`${BASE}/documents`, { waitUntil: 'load' });
  await page.select('main select[name=status]', 'effective');
  await page.select('main select[name=category]', await page.$eval('main select[name=category]', (s) => [...s.options].find((o) => o.textContent.includes('Berita acara')).value));
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('main form[role=search] button[type=submit]')]);
  const rows = await page.$$eval('[data-testid=search-row]', (trs) => trs.map((tr) => tr.innerText));
  if (rows.length !== 1 || !rows[0].includes(d3.number) || !rows[0].includes('Berlaku')) throw new Error('filtered list: ' + rows.join(' | '));
  await page.screenshot({ path: `${OUT}/documents-list.png`, fullPage: true });
  await page.goto(`${BASE}/documents?status=rejected`, { waitUntil: 'load' });
  if ((await page.$$('[data-testid=search-row]')).length !== 0) throw new Error('rejected filter shows the effective document');
  await page.goto(`${BASE}/documents?q=zzqx`, { waitUntil: 'load' });
  await waitText(page, 'Tidak ada dokumen yang cocok');
});
await step('lifecycle (D7): expiry reminder and dashboard, archive, trash and restore', async () => {
  const inDays = (n) => new Date(Date.now() + 7 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);
  const status = () => page.$eval('[data-testid=document-status]', (el) => el.textContent);
  const confirm = async (label) => {
    await page.waitForSelector('[role=alertdialog]');
    await page.$$eval('[role=alertdialog] button', (bs, l) => bs.find((b) => b.textContent.includes(l)).click(), label);
  };
  // Expiry in 20 days: the document owner (Dewi) gets the 30-day reminder; the dashboard lists it as expiring.
  await page.goto(d3.url, { waitUntil: 'load' });
  await openDialog('Ubah');
  await page.$eval('[role=dialog] input[name=expiryDate]', (el, v) => { el.value = v; }, inDays(20));
  await submitDialog();
  await page.waitForFunction(() => !document.querySelector('[role=dialog]'), { timeout: 15000 });
  await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' });
  await page.waitForFunction((n) => { const t = document.querySelector('[data-testid=dashboard-expiring]')?.innerText ?? ''; return t.includes(n) && t.includes('20 hari lagi'); }, { timeout: 15000 }, d3.number);
  await page.waitForFunction(() => document.querySelector('[data-testid=dashboard-categories]')?.innerText.includes('Berita acara'), { timeout: 15000 });
  if (!(await page.$('[data-testid=dashboard-storage]'))) throw new Error('storage card missing for the owner');
  await page.screenshot({ path: `${OUT}/dashboard.png`, fullPage: true });
  await page.goto(`${BASE}/notifications`, { waitUntil: 'load' });
  await waitText(page, 'Dokumen kedaluwarsa');
  // Archive: still readable, frozen; then to the trash, back again, and unarchived.
  await page.goto(d3.url, { waitUntil: 'load' });
  await waitHydrated(page, '[data-testid=archive-document]'); await page.click('[data-testid=archive-document]');
  await confirm('Arsipkan');
  await page.waitForFunction(() => document.querySelector('[data-testid=document-status]')?.textContent === 'Diarsipkan' && document.querySelector('[data-testid=archived-note]'), { timeout: 15000 });
  if (await page.evaluate(() => [...document.querySelectorAll('main a')].some((a) => a.textContent.includes('Unggah versi baru')))) throw new Error('new version offered on an archived document');
  await waitHydrated(page, '[data-testid=trash-document]'); await page.click('[data-testid=trash-document]');
  await confirm('Pindahkan ke sampah');
  await page.waitForFunction(() => location.pathname.startsWith('/folders/'), { timeout: 15000 });
  await page.goto(`${BASE}/trash`, { waitUntil: 'load' });
  await page.waitForFunction((n) => document.querySelector('[data-testid=trash-row]')?.innerText.includes(n), { timeout: 15000 }, d3.number);
  await page.screenshot({ path: `${OUT}/trash.png`, fullPage: true });
  await waitHydrated(page, '[data-testid=restore-document]'); await page.click('[data-testid=restore-document]');
  await page.waitForFunction(() => !document.querySelector('[data-testid=trash-row]'), { timeout: 15000 });
  await page.goto(d3.url, { waitUntil: 'load' });
  if ((await status()) !== 'Diarsipkan') throw new Error('restored document is not archived');
  await waitHydrated(page, '[data-testid=unarchive-document]'); await page.click('[data-testid=unarchive-document]');
  await page.waitForFunction(() => document.querySelector('[data-testid=document-status]')?.textContent === 'Berlaku', { timeout: 15000 });
  await page.goto(`${BASE}/settings/audit?entity=document`, { waitUntil: 'load' });
  for (const x of ['mengarsipkan', 'memindahkan ke sampah', 'membuka arsip']) await waitText(page, x);
});
await step('audit (D8): direct appointment on a Rahasia document, activity card, audit filters', async () => {
  const setConfidentiality = async (label) => {
    await page.goto(d3.url, { waitUntil: 'load' });
    await openDialog('Ubah'); await dialogSelect(page, 'confidentiality', label); await submitDialog();
    await page.waitForFunction(() => !document.querySelector('[role=dialog]'), { timeout: 15000 });
  };
  // Rahasia: Budi (manager with Kelola on Keuangan) no longer sees it, until Dewi appoints him on the document.
  await setConfidentiality('Rahasia');
  const p = await budiPage();
  await p.goto(d3.url, { waitUntil: 'load' }); await waitText(p, 'Data tidak ditemukan');
  await page.goto(d3.url, { waitUntil: 'load' });
  await waitHydrated(page, '[data-testid=appoint-user]'); await page.click('[data-testid=appoint-user]');
  await page.waitForSelector('[role=dialog] select[name=userId]'); await dialogSelect(page, 'userId', 'Budi Hartono'); await submitDialog();
  await page.waitForFunction(() => !document.querySelector('[role=dialog]') && document.querySelector('[data-testid=appointee-row]')?.innerText.includes('Budi Hartono'), { timeout: 15000 });
  await p.goto(d3.url, { waitUntil: 'load' }); await p.waitForSelector('[data-testid=document-number]', { timeout: 15000 });
  if (await p.$('[data-testid=appointees]') || await p.$('[data-testid=document-activity]')) throw new Error('appointee sees appointments or the audit trail');
  await page.waitForFunction(() => document.querySelector('[data-testid=document-activity]')?.innerText.includes('mengubah akses'), { timeout: 15000 });
  await page.screenshot({ path: `${OUT}/document-appointed.png`, fullPage: true });
  await waitHydrated(page, '[data-testid=remove-appointee]'); await page.click('[data-testid=remove-appointee]');
  await page.waitForSelector('[role=alertdialog]');
  await page.$$eval('[role=alertdialog] button', (bs) => bs.find((b) => b.textContent.trim() === 'Cabut').click());
  await page.waitForFunction(() => !document.querySelector('[role=alertdialog]') && !document.querySelector('[data-testid=appointee-row]'), { timeout: 15000 });
  await p.goto(d3.url, { waitUntil: 'load' }); await waitText(p, 'Data tidak ditemukan');
  await setConfidentiality('Internal');
  await p.goto(d3.url, { waitUntil: 'load' }); await p.waitForSelector('[data-testid=document-number]', { timeout: 15000 });
  await budi.browserContext().close(); budi = null;
  // The document's trail, filtered: access changes, then previews and downloads.
  const id = d3.url.split('/').pop();
  await page.goto(`${BASE}/settings/audit?document=${id}&group=access`, { waitUntil: 'load' });
  const rows = await page.$$eval('[data-testid=audit-row]', (trs) => trs.map((tr) => tr.innerText));
  if (rows.length !== 2 || !rows.every((r) => r.includes('Budi Hartono (ditunjuk langsung)')) || !rows[0].includes('dicabut')) throw new Error('access rows: ' + rows.join(' | '));
  await page.screenshot({ path: `${OUT}/audit.png`, fullPage: true });
  await page.goto(`${BASE}/settings/audit?document=${id}&group=read`, { waitUntil: 'load' });
  const read = await page.$$eval('[data-testid=audit-row]', (trs) => trs.map((tr) => tr.innerText));
  if (!read.length || !read.every((r) => /melihat|mengunduh|membandingkan versi/.test(r))) throw new Error('read rows: ' + read.join(' | '));
});
await step('ai (D9): summary and questions with sources, change summary, Tanya AI, metadata suggestion, audit', async () => {
  await page.goto(d3.url, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid=document-ai]', { timeout: 15000 });
  if (!(await page.$('[data-testid=ai-summarize]'))) {
    const why = await page.$eval('[data-testid=ai-blocked]', (el) => el.textContent);
    if (why.includes('belum dikonfigurasi')) { console.log('SKIP ai (D9): run the server with the mock gateway (scripts/mock-ai-gateway.mjs)'); return; }
    throw new Error('AI blocked: ' + why);
  }
  // DMS-AI-001/002: summary and a question, each with the cited passages from the app's own text.
  await waitHydrated(page, '[data-testid=ai-summarize]'); await page.click('[data-testid=ai-summarize]');
  await page.waitForFunction(() => document.querySelector('[data-testid=ai-output]')?.textContent.startsWith('[MOCK AI]') && document.querySelector('[data-testid=document-ai] [data-testid=ai-sources]'), { timeout: 30000 });
  await page.type('[data-testid=document-ai] [data-testid=ai-question]', 'Berapa batas kas kecil?'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => { const a = document.querySelector('[data-testid=ai-chat-answer]'); return a?.textContent.includes('Pertanyaan: Berapa batas kas kecil?') && a.parentElement.querySelector('[data-testid=ai-sources]'); }, { timeout: 30000 });
  await page.screenshot({ path: `${OUT}/document-ai.png`, fullPage: true });
  // DMS-AI-004: change summary on the compare page.
  await page.goto(`${d3.url}/compare`, { waitUntil: 'load' });
  await waitHydrated(page, '[data-testid=ai-changes]'); await page.click('[data-testid=ai-changes]');
  await page.waitForFunction(() => document.querySelector('[data-testid=change-ai] [data-testid=ai-output]')?.textContent.startsWith('[MOCK AI]'), { timeout: 30000 });
  // DMS-AI-005: Tanya AI over the catalogue.
  await page.goto(`${BASE}/assistant`, { waitUntil: 'load' });
  await waitHydrated(page, '[data-testid=ai-question]');
  await page.type('[data-testid=ai-question]', 'Dokumen apa yang akan kedaluwarsa?'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-testid=ai-chat-answer]')?.textContent.includes('Pertanyaan: Dokumen apa yang akan kedaluwarsa?'), { timeout: 30000 });
  await page.screenshot({ path: `${OUT}/assistant.png`, fullPage: true });
  // DMS-AI-003: metadata proposal fills the form; not offered for Rahasia.
  const txtPath = path.resolve(OUT, 'Prosedur_Gudang.txt');
  writeFileSync(txtPath, 'Prosedur penerimaan barang di gudang.\n\nPetugas QC memeriksa setiap penerimaan dalam 24 jam.');
  await page.goto(`${BASE}/documents/new`, { waitUntil: 'load' });
  await waitHydrated(page, '[data-testid=file-input]');
  await (await page.$('[data-testid=file-input]')).uploadFile(txtPath);
  await page.waitForSelector('[data-testid=ai-suggest]', { timeout: 30000 });
  await waitHydrated(page, '[data-testid=ai-suggest]'); await page.click('[data-testid=ai-suggest]');
  await page.waitForSelector('[data-testid=ai-suggest-message]', { timeout: 30000 });
  const form = await page.evaluate(() => ['title', 'categoryId', 'tags', 'description'].map((n) => document.querySelector(`main [name=${n}]`).value));
  if (form[0] !== 'Mock Prosedur_Gudang' || !form[1] || form[2] !== 'mock, uji' || !form[3]) throw new Error('suggestion not applied: ' + JSON.stringify(form));
  await page.screenshot({ path: `${OUT}/upload-ai-suggest.png`, fullPage: true });
  await page.select('main select[name=confidentiality]', 'confidential');
  await page.waitForSelector('[data-testid=suggest-blocked]', { timeout: 15000 });
  // Every use is in the audit log (who, which document and version); questions and answers are not stored.
  const id = d3.url.split('/').pop();
  await page.goto(`${BASE}/settings/audit?document=${id}&group=ai`, { waitUntil: 'load' });
  const rows = await page.$$eval('[data-testid=audit-row]', (trs) => trs.map((tr) => tr.innerText));
  for (const x of ['meringkas dengan AI', 'bertanya ke AI tentang', 'meringkas perubahan dengan AI']) if (!rows.some((r) => r.includes(x))) throw new Error(`audit missing "${x}": ` + rows.join(' | '));
  if (rows.some((r) => r.includes('Berapa batas'))) throw new Error('question stored in the audit log');
});
await step('mobile layout + drawer', async () => {
  await page.setViewport({ width: 390, height: 844 }); await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle0' });
  await page.screenshot({ path: `${OUT}/dashboard-mobile.png` });
  await page.click('[aria-label="Buka menu"]'); await page.waitForSelector('[role=dialog]'); await new Promise((r) => setTimeout(r, 400)); await page.screenshot({ path: `${OUT}/drawer-mobile.png` });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth); if (overflow) throw new Error('horizontal overflow');
});
await step('dark mode', async () => {
  await page.setViewport({ width: 1440, height: 900 }); await page.keyboard.press('Escape');
  await page.evaluate(() => { localStorage.setItem('theme', 'dark'); }); await page.reload({ waitUntil: 'load' }); await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: `${OUT}/dashboard-dark.png` });
});
await browser.close();
if (failures) { console.error(`${failures} step(s) failed`); process.exit(1); }
