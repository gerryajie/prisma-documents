/**
 * Browser E2E smoke for Prisma Documents (auth, shell, responsive, dark mode).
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
  const docUrl = page.url().split('?')[0];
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
