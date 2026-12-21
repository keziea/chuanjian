'use strict';

/** 打包产物冒烟：启动 release/win-unpacked/川笺.exe，打开一份 TXT 与一份 70MiB 大文件。 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

(async () => {
  const ROOT = path.resolve(__dirname, '..');
  const exe = path.join(ROOT, 'release', 'win-unpacked', '川笺.exe');
  if (!fs.existsSync(exe)) throw new Error('未找到打包产物：' + exe);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-pkg-'));
  const app = await electron.launch({
    executablePath: exe,
    args: ['--cj-e2e'],
    env: { ...process.env, CJ_USER_DATA: ud, CJ_E2E: '1' },
    timeout: 30000,
  });
  const errors = [];
  const win = await app.firstWindow({ timeout: 30000 });
  win.on('pageerror', (e) => errors.push(e.message));
  win.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await win.waitForFunction(() => !!window.__CJ_APP__, null, { timeout: 20000 });
  await win.waitForTimeout(500);
  const title = await win.title();
  const fixture = path.join(ROOT, 'tests', 'artifacts', 'fixtures', 'novel.txt');
  await win.evaluate((p) => window.__CJ_APP__.openPath(p), fixture);
  await win.waitForTimeout(700);
  const s1 = await win.evaluate(() => window.__CJ_DEBUG__.getState());
  const big = path.join(ROOT, 'tests', 'artifacts', 'fixtures', 'huge-70mb.log');
  await win.evaluate((p) => window.__CJ_APP__.openPath(p), big);
  await win.waitForTimeout(1000);
  const s2 = await win.evaluate(() => window.__CJ_DEBUG__.getState());
  const rows = await win.locator('.ed-row').count();
  const out = path.join(__dirname, 'artifacts', 'packaged-smoke.png');
  await win.screenshot({ path: out });
  console.log(JSON.stringify({ title, txt: s1.mode, huge: s2.mode, hugeRows: rows, errors }, null, 2));
  const ok = title === '川笺' && s1.mode === 'full' && s2.mode === 'huge' && rows > 3 && rows <= 80 && errors.length === 0;
  console.log(ok ? 'PACKAGED SMOKE OK' : 'PACKAGED SMOKE FAILED');
  await app.evaluate(({ app: e }) => e.exit(0)).catch(() => {});
  await app.close().catch(() => {});
  try { fs.rmSync(ud, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });