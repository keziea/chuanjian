'use strict';

/**
 * 川笺端到端冒烟（Playwright 驱动真实 Electron）：
 *   node tests/e2e.cjs
 * 使用隔离的用户数据目录 tests/artifacts/userdata-*，不改动本机已有设置；
 * 截图输出到 tests/artifacts/，供人工复核界面。
 */

const fs = require('node:fs');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const ART = path.join(__dirname, 'artifacts');
const FIX = path.join(ART, 'fixtures');
const STAMP = new Date().toISOString().replace(/[:.]/g, '-');
const USERDATA = path.join(ART, 'userdata-' + STAMP);

const results = [];
function check(name, cond, extra) {
  results.push({ name, ok: !!cond, extra });
  console.log((cond ? '  ✓ ' : '  ✗ ') + name + (extra != null ? ' — ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  if (!cond) process.exitCode = 1;
}

function ensureFixtures() {
  fs.mkdirSync(FIX, { recursive: true });
  // 小说文本（TXT）
  const novelLines = ['第一章 山雨欲来', ''];
  for (let i = 0; i < 36; i++) {
    novelLines.push(`　　夜色压着青石长街，药铺檐下的灯笼被风推得轻轻打旋。第 ${i + 1} 次敲更声从巷口传来，陈皮把最后一味药材归进抽屉，指尖还留着微苦的香气。`);
    novelLines.push('　　他抬头看见门外站着一个披雨衣的人，那人只说了一句话：“川笺，该落笔了。”');
    novelLines.push('');
  }
  novelLines.push('第二章 落笔从容', '', '　　万卷如川，落笔从容。窗外雨声渐密，纸面上的墨迹却一丝不乱。');
  fs.writeFileSync(path.join(FIX, 'novel.txt'), novelLines.join('\r\n'), 'utf8');

  fs.writeFileSync(path.join(FIX, 'notes.md'), [
    '# 川笺 · 使用札记',
    '',
    '> 万卷如川，落笔从容。',
    '',
    '## 一、为什么快',
    '',
    '川笺把打开文件拆成两条通道：小文件**完整编辑**，大文件进入**极速只读**。',
    '',
    '- 首屏不等索引：只读前 256 KB，先看见文字',
    '- 后台稀疏索引：每 128 行记一个检查点',
    '- 视口按需读取：滚到哪里读到哪里',
    '',
    '### 代码示例',
    '',
    '```ts',
    'const HUGE_THRESHOLD = 48 * 1024 * 1024;',
    'function open(name: string) {',
    '  return name.endsWith(".txt") ? "TXT" : "其他文本";',
    '}',
    '```',
    '',
    '## 二、功能清单',
    '',
    '| 功能 | 说明 |',
    '| --- | --- |',
    '| 查找替换 | 支持正则与全词匹配 |',
    '| 文本工具 | 排序、去重、JSON 格式化 |',
    '| 主题 | 暖笺、宣纸、雾青、樱霞、松墨、夜航 |',
    '',
    '- [x] 多标签与会话恢复',
    '- [ ] 插件市场（后续版本）',
    '',
    '---',
    '',
    '更多内容见 [用户手册](docs/05_质量篇/03_用户操作手册.md)。',
  ].join('\n'), 'utf8');

  fs.writeFileSync(path.join(FIX, 'data.json'), JSON.stringify({
    name: '川笺', version: '1.0.0', theme: 'warm', features: ['虚拟渲染', '双通道大文件', '六套主题'],
    nested: { threshold: 50331648, limits: { wrapLines: 300000, previewChars: 1500000 }, ok: true },
  }, null, 2), 'utf8');

  fs.writeFileSync(path.join(FIX, 'table.csv'), ['姓名,部门,备注', '张三,研发,"负责引擎, 性能优化"', '李四,设计,"喜欢 ""暖笺"" 主题"', '王五,产品,文档与体验'].join('\n'), 'utf8');

  fs.writeFileSync(path.join(FIX, 'gbk.txt'), Buffer.from('这是一段 GB18030 编码的中文文本。\r\n第二行：川笺自动识别编码。\r\n', 'latin1'));

  // 真正用 iconv 写 GB18030
  const iconv = require('iconv-lite');
  fs.writeFileSync(path.join(FIX, 'gbk.txt'), iconv.encode('这是一段 GB18030 编码的中文文本。\r\n第二行：川笺自动识别编码。\r\n', 'gb18030'));

  fs.writeFileSync(path.join(FIX, 'editable.txt'), '第一行：待编辑\n第二行：保持不变\n', 'utf8');

  // 极速模式测试文件：约 70 MiB，行号与「第 N 行」一一对应（便于校验稀疏索引跳转）
  const huge = path.join(FIX, 'huge-70mb.log');
  if (!fs.existsSync(huge) || fs.statSync(huge).size < 60 * 1024 * 1024) {
    const fd = fs.openSync(huge, 'w');
    let g = 0;
    for (let c = 0; c < 18; c++) {
      const parts = [];
      let bytes = 0;
      while (bytes < 4 * 1024 * 1024) {
        const line = `[2026-12-21 09:${String(Math.floor(g / 60) % 60).padStart(2, '0')}:${String(g % 60).padStart(2, '0')}] INFO  川笺极速模式日志 第 ${String(g).padStart(8, '0')} 行 模块=engine 状态=ok 关键字=星河\n`;
        parts.push(line);
        bytes += Buffer.byteLength(line, 'utf8');
        g++;
      }
      fs.writeSync(fd, Buffer.from(parts.join(''), 'utf8'));
    }
    fs.closeSync(fd);
  }
  return { novel: path.join(FIX, 'novel.txt'), notes: path.join(FIX, 'notes.md'), json: path.join(FIX, 'data.json'), csv: path.join(FIX, 'table.csv'), gbk: path.join(FIX, 'gbk.txt'), editable: path.join(FIX, 'editable.txt'), huge };
}

const wait = (win, ms) => win.waitForTimeout(ms);

(async () => {
  fs.mkdirSync(ART, { recursive: true });
  fs.mkdirSync(USERDATA, { recursive: true });
  const fx = ensureFixtures();
  const app = await electron.launch({
    executablePath: path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe'),
    args: ['.', '--cj-e2e', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'],
    cwd: ROOT,
    env: { ...process.env, CJ_USER_DATA: USERDATA, CJ_E2E: '1' },
    timeout: 30000,
  });
  const consoleErrors = [];
  app.process().stderr.on('data', (d) => {
    const s = String(d);
    if (!/Waiting for the debugger|DevTools/.test(s)) console.error('[main:err]', s.trim());
  });
  const win = await app.firstWindow({ timeout: 30000 });
  win.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  win.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

  const shot = async (name) => {
    await wait(win, 260);
    const p = path.join(ART, name);
    await win.screenshot({ path: p });
    console.log('  📸 ' + name);
    return p;
  };
  const state = () => win.evaluate(() => window.__CJ_DEBUG__.getState());
  const rows = () => win.evaluate(() => document.querySelectorAll('.ed-row').length);
  const appEval = (fn, arg) => win.evaluate(fn, arg);

  try {
    await win.waitForLoadState('domcontentloaded');
    await win.waitForFunction(() => !!window.__CJ_APP__, null, { timeout: 15000 });
    await wait(win, 600);

    console.log('\n[1] 欢迎页与初始状态');
    check('应用启动并完成初始化', await appEval(() => !!window.__CJ_APP__));
    check('默认主题为暖笺', (await state()).theme === 'warm');
    check('欢迎页可见', await win.locator('#welcome-host .welcome, .welcome').first().isVisible().catch(() => false));
    await shot('01-welcome.png');

    console.log('\n[2] 打开 TXT（完整编辑通道）');
    const t0 = Date.now();
    await appEval((p) => window.__CJ_APP__.openPath(p), fx.novel);
    await wait(win, 500);
    const s2 = await state();
    check('TXT 已打开为 full 模式', s2.mode === 'full' && s2.editorKind === 'full', `耗时 ${Date.now() - t0}ms`);
    check('TXT 识别为 plaintext / LF 归一', await appEval(() => {
      const t = window.__CJ_APP__.activeTab || window.__CJ_APP__.tabs.find((x) => x.id === window.__CJ_APP__.activeId);
      return !!t && t.language === 'plaintext' && t.encoding === 'utf8' && t.eol === 'CRLF';
    }));
    const rowCount = await rows();
    check('虚拟列表只渲染视口行', rowCount > 5 && rowCount < 120, `DOM 行数=${rowCount}`);
    const fill = await appEval(() => {
      const card = document.querySelector('#editor-card').getBoundingClientRect();
      const mount = document.querySelector('#editor-mount').getBoundingClientRect();
      return mount.height / card.height;
    });
    check('编辑区填满卡片高度（不被欢迎容器挤占）', fill > 0.85, fill.toFixed(2));
    await shot('02-editor-txt.png');

    console.log('\n[3] 键盘输入 / 撤销 / 重做');
    await win.locator('.ed-scroller').click({ position: { x: 260, y: 120 } });
    await wait(win, 150);
    await win.keyboard.type('川笺输入测试');
    await wait(win, 250);
    const typed = await appEval(() => window.__CJ_APP__.tabs.find((x) => x.id === window.__CJ_APP__.activeId).model.getText());
    check('真实键盘输入进入文本模型', typed.includes('川笺输入测试'));
    check('输入后标签变脏', await appEval(() => {
      const a = window.__CJ_APP__; return a.isTabDirty(a.tabs.find((x) => x.id === a.activeId));
    }));
    await win.keyboard.press('Control+z');
    await wait(win, 200);
    const afterUndo = await appEval(() => window.__CJ_APP__.tabs.find((x) => x.id === window.__CJ_APP__.activeId).model.getText());
    check('Ctrl+Z 撤销输入', !afterUndo.includes('川笺输入测试'));
    await win.keyboard.press('Control+y');
    await wait(win, 200);
    const afterRedo = await appEval(() => window.__CJ_APP__.tabs.find((x) => x.id === window.__CJ_APP__.activeId).model.getText());
    check('Ctrl+Y 重做输入', afterRedo.includes('川笺输入测试'));
    await win.keyboard.press('Control+z');
    await wait(win, 200);

    console.log('\n[4] Markdown 编辑 + 分屏预览 + 大纲');
    await appEval((p) => window.__CJ_APP__.openPath(p), fx.notes);
    await wait(win, 500);
    await appEval(() => window.__CJ_APP__.togglePreview());
    await wait(win, 700);
    const s4 = await state();
    check('Markdown 已打开', s4.mode === 'full' && s4.tabs >= 2);
    check('分屏预览已展开', s4.previewOpen === true);
    const previewH1 = await win.locator('#preview-host h1').first().textContent().catch(() => null);
    check('Markdown 预览渲染出标题', !!previewH1 && previewH1.includes('川笺'), previewH1);
    const tableRows = await win.locator('#preview-host table tr').count();
    check('Markdown 预览渲染出表格', tableRows >= 3, `tr=${tableRows}`);
    const codeBlocks = await win.locator('#preview-host pre code').count();
    check('Markdown 预览渲染出代码块', codeBlocks >= 1);
    await shot('03-markdown-preview.png');
    await appEval(() => window.__CJ_APP__.showOutline());
    await wait(win, 400);
    const outlineItems = await win.locator('#sidebar-host .outline-item, #sidebar-host [data-line]').count();
    check('大纲面板列出标题', outlineItems >= 3, `items=${outlineItems}`);
    await shot('04-outline.png');

    console.log('\n[5] 查找与替换');
    await win.keyboard.press('Control+f');
    await wait(win, 400);
    await win.keyboard.type('川笺');
    await wait(win, 700);
    const findState = await state();
    check('查找条打开并统计命中', findState.findOpen === true && findState.findTotal >= 2, `命中=${findState.findTotal}`);
    const matchMarks = await win.locator('.ed-match').count();
    check('编辑器内出现命中高亮', matchMarks >= 1, `marks=${matchMarks}`);
    await shot('05-findbar.png');
    await win.locator('[data-action="find.toggleReplace"]').click();
    await wait(win, 250);
    await win.locator('#replace-input').fill('川笺编辑器');
    await wait(win, 200);
    await win.locator('[data-action="find.replaceAll"]').click();
    await wait(win, 900);
    const replacedText = await appEval(() => window.__CJ_APP__.tabs.find((x) => x.id === window.__CJ_APP__.activeId).model.getText());
    const cnt = (s, sub) => s.split(sub).length - 1;
    check('全部替换生效且结果正确', cnt(replacedText, '川笺编辑器') === 2 && cnt(replacedText, '川笺') === 2, `替换后 川笺编辑器×${cnt(replacedText, '川笺编辑器')}`);
    await shot('05b-replace.png');
    await win.keyboard.press('Escape');
    await wait(win, 250);
    await win.keyboard.press('Control+z');
    await wait(win, 400);
    const restored = await appEval(() => window.__CJ_APP__.tabs.find((x) => x.id === window.__CJ_APP__.activeId).model.getText());
    check('替换全部可单步撤销', cnt(restored, '川笺编辑器') === 0 && cnt(restored, '川笺') === 2);

    console.log('\n[5b] 文本工具与跳行');
    await appEval(() => {
      const a = window.__CJ_APP__; a.host.fullEditor.selectAll(); return null;
    });
    await appEval(() => window.__CJ_APP__.runCommand('edit.upper'));
    await wait(win, 400);
    const upperText = await appEval(() => window.__CJ_APP__.tabs.find((x) => x.id === window.__CJ_APP__.activeId).model.getText());
    check('文本工具：全部大写（选区）', upperText.includes('川笺 · 使用札记') && upperText.includes('CONST HUGE_THRESHOLD'), 'ts code uppercased');
    await appEval(() => window.__CJ_APP__.undo());
    await wait(win, 300);
    const backText = await appEval(() => window.__CJ_APP__.tabs.find((x) => x.id === window.__CJ_APP__.activeId).model.getText());
    check('文本工具变换可撤销', backText.includes('const HUGE_THRESHOLD') && !backText.includes('CONST HUGE_THRESHOLD'));
    await win.keyboard.press('Control+g');
    await wait(win, 300);
    await win.keyboard.type('20');
    await win.keyboard.press('Enter');
    await wait(win, 450);
    const curLine = await appEval(() => window.__CJ_APP__.host.fullEditor.cursor.line);
    check('Ctrl+G 跳转到第 20 行', curLine === 19, `cursor.line=${curLine}`);
    await win.keyboard.press('Escape');
    await wait(win, 200);

    console.log('\n[6] 命令面板');
    await win.keyboard.press('Control+Shift+p');
    await wait(win, 400);
    const paletteVisible = await win.locator('.palette').first().isVisible().catch(() => false);
    check('命令面板打开', paletteVisible);
    await shot('06-palette.png');
    await win.keyboard.press('Escape');
    await wait(win, 250);

    console.log('\n[6b] 专注模式');
    await appEval(() => window.__CJ_APP__.toggleFocusMode());
    await wait(win, 500);
    check('专注模式可进入', (await state()).focusMode === true);
    await shot('06b-focus.png');
    await appEval(() => window.__CJ_APP__.toggleFocusMode());
    await wait(win, 300);
    check('专注模式可退出', (await state()).focusMode === false);

    console.log('\n[7] 六套主题');
    const themeIds = ['warm', 'xuan', 'mist', 'sakura', 'pine', 'night'];
    for (const id of themeIds) {
      await appEval((t) => window.__CJ_APP__.setTheme(t), id);
      await wait(win, 120);
      const attr = await appEval(() => document.documentElement.getAttribute('data-theme'));
      check(`主题 ${id} 生效`, attr === id);
      if (id === 'night') await shot('07-theme-night.png');
      if (id === 'sakura') await shot('08-theme-sakura.png');
    }
    await appEval(() => window.__CJ_APP__.setTheme('warm'));
    await wait(win, 150);

    console.log('\n[8] 设置面板');
    await appEval(() => window.__CJ_APP__.openSettings('appearance'));
    await wait(win, 400);
    check('设置弹窗打开', await win.locator('.settings-modal').first().isVisible().catch(() => false));
    await shot('09-settings.png');
    await win.keyboard.press('Escape');
    await wait(win, 250);

    console.log('\n[9] JSON / CSV 预览与 GB18030 打开');
    await appEval((p) => window.__CJ_APP__.openPath(p), fx.json);
    await wait(win, 450);
    await appEval(() => window.__CJ_APP__.togglePreview());
    await wait(win, 600);
    const jsonNote = await win.locator('#preview-host .json-note, #preview-host .preview-note, #preview-host [class*="note"]').first().textContent().catch(() => '');
    check('JSON 预览通过校验', (await win.locator('#preview-host [class*="json"], #preview-host pre').count()) > 0, jsonNote || 'ok');
    await appEval((p) => window.__CJ_APP__.openPath(p), fx.csv);
    await wait(win, 500);
    await appEval(() => { const a = window.__CJ_APP__; if (!a.previewOpen) a.togglePreview(); });
    await wait(win, 600);
    const csvHeaders = await win.locator('#preview-host table th').allTextContents().catch(() => []);
    check('CSV 预览渲染为表格', csvHeaders.includes('姓名') && csvHeaders.includes('备注'), csvHeaders.join('|'));
    await shot('10-csv-preview.png');

    await appEval((p) => window.__CJ_APP__.openPath(p), fx.gbk);
    await wait(win, 450);
    const gbkTab = await appEval(() => {
      const a = window.__CJ_APP__; const t = a.tabs.find((x) => x.id === a.activeId);
      return { encoding: t.encoding, eol: t.eol, text: t.model.getText(), language: t.language };
    });
    check('GB18030 自动探测并正确解码', gbkTab.encoding === 'gb18030' && gbkTab.text.includes('川笺自动识别编码') && gbkTab.eol === 'CRLF', gbkTab.encoding);

    console.log('\n[10] 编辑并保存到磁盘');
    await appEval((p) => window.__CJ_APP__.openPath(p), fx.editable);
    await wait(win, 450);
    await appEval(() => {
      const a = window.__CJ_APP__;
      a.host.fullEditor.setCursor({ line: 1, col: 0 });
      a.host.fullEditor.insertText('插入：');
    });
    await wait(win, 200);
    await win.keyboard.press('Control+s');
    await wait(win, 700);
    const disk = fs.readFileSync(fx.editable, 'utf8');
    check('Ctrl+S 写回磁盘', disk.includes('插入：第二行'), disk.replace(/\n/g, '\\n'));

    console.log('\n[11] 70 MiB 大文件极速模式');
    const bigPath = path.join(ART, 'huge-copy.log');
    fs.copyFileSync(fx.huge, bigPath);
    const bigSize = fs.statSync(bigPath).size;
    const tBig = Date.now();
    await appEval((p) => window.__CJ_APP__.openPath(p), bigPath);
    await wait(win, 300);
    const openMs = Date.now() - tBig;
    const sBig = await state();
    check('大文件进入极速只读模式', sBig.mode === 'huge' && sBig.editorKind === 'huge', `${(bigSize / 1048576).toFixed(1)} MiB，含等待 ${openMs}ms`);
    const hugeRows = await rows();
    check('极速模式首屏 DOM 行数受限', hugeRows > 5 && hugeRows <= 80, `rows=${hugeRows}`);
    const rate = await appEval(async () => {
      // 用 rAF 间隔粗略估计显示刷新率（VSync 跟随）
      return await new Promise((resolve) => {
        const ts = [];
        function tick(t) { ts.push(t); if (ts.length < 40) requestAnimationFrame(tick); else {
          const d = []; for (let i = 1; i < ts.length; i++) d.push(ts[i] - ts[i - 1]);
          resolve({ avg: d.reduce((a, b) => a + b, 0) / d.length, max: Math.max(...d) });
        } }
        requestAnimationFrame(tick);
      });
    });
    console.log(`  ℹ rAF 间隔均值 ${rate.avg.toFixed(2)}ms（约 ${(1000 / rate.avg).toFixed(0)} Hz），最大 ${rate.max.toFixed(1)}ms`);
    await shot('11-huge-mode.png');
    // 等待后台索引完成（最多 12 秒）
    let indexed = false;
    for (let i = 0; i < 60; i++) {
      await wait(win, 200);
      indexed = await appEval(() => {
        const a = window.__CJ_APP__; const t = a.tabs.find((x) => x.id === a.activeId);
        return !!(t && t.hugeIndexed);
      });
      if (indexed) break;
    }
    const hugeInfo = await appEval(() => {
      const a = window.__CJ_APP__; const t = a.tabs.find((x) => x.id === a.activeId);
      return { totalLines: t.hugeTotalLines, elapsedMs: t.hugeElapsedMs, checkpoints: t.hugeCheckpoints, progress: t.hugeProgress };
    });
    check('后台稀疏索引完成', indexed, hugeInfo);
    // 连续滚动压力：每帧推进 180px，共 90 帧，测帧间隔（paint + IPC 读取 + DOM 更新）
    const scrollPerf = await appEval(async () => {
      const sc = document.querySelector('.huge-shell .ed-scroller');
      sc.scrollTop = 0;
      const deltas = [];
      await new Promise((resolve) => {
        let last = performance.now(); let n = 0;
        function step(t) {
          if (n > 0) deltas.push(t - last);
          last = t;
          sc.scrollTop += 180;
          n++;
          if (n < 92) requestAnimationFrame(step); else resolve();
        }
        requestAnimationFrame(step);
      });
      deltas.shift();
      const sorted = deltas.slice().sort((a, b) => a - b);
      const sum = deltas.reduce((a, b) => a + b, 0);
      return {
        frames: deltas.length,
        avg: +(sum / deltas.length).toFixed(2),
        p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2),
        max: +sorted[sorted.length - 1].toFixed(2),
        over83: deltas.filter((d) => d > 8.3).length,
        over167: deltas.filter((d) => d > 16.7).length,
      };
    });
    console.log(`  ℹ 连续滚动 ${scrollPerf.frames} 帧：均值 ${scrollPerf.avg}ms / p95 ${scrollPerf.p95}ms / 最大 ${scrollPerf.max}ms，>8.3ms ${scrollPerf.over83} 帧，>16.7ms ${scrollPerf.over167} 帧`);
    check('极速模式连续滚动流畅（p95 帧间隔 < 12ms）', scrollPerf.p95 < 12, scrollPerf);
    // 滚动到 50% 附近，验证行号跳转与读取
    await appEval(() => {
      const a = window.__CJ_APP__; const t = a.tabs.find((x) => x.id === a.activeId);
      a.host.hugeAdapter.scrollToLine(Math.floor((t.hugeTotalLines || 1000) * 0.5));
    });
    await wait(win, 500);
    const midRows = await win.locator('.ed-row').allTextContents();
    check('极速模式跳转后仍显示日志行', midRows.length > 3 && midRows.some((x) => x.includes('川笺极速模式日志')), `rows=${midRows.length}`);
    const firstRow = await appEval(() => {
      const g = document.querySelector('.huge-shell .ed-gutter-row');
      const r = document.querySelector('.ed-rows .ed-row');
      return { gutter: g ? g.textContent : '', text: r ? r.textContent : '' };
    });
    const gm = /第 (\d{8}) 行/.exec(firstRow.text);
    const gn = parseInt(firstRow.gutter, 10);
    check('跳转后行号与内容一致', !!gm && Math.abs(parseInt(gm[1], 10) - gn) <= 8 && gn > 300000, `${firstRow.gutter} | ${firstRow.text.slice(0, 74)}`);
    // 滚到文末：验证尾部块加载、末行可见且不会因“还有更多”判断失误而反复取块
    await appEval(() => {
      const a = window.__CJ_APP__; const t = a.tabs.find((x) => x.id === a.activeId);
      a.host.hugeAdapter.scrollToLine((t.hugeTotalLines || 1000) - 1);
    });
    await wait(win, 450);
    const endInfo = await appEval(() => {
      const a = window.__CJ_APP__; const t = a.tabs.find((x) => x.id === a.activeId);
      const rows = Array.from(document.querySelectorAll('.huge-shell .ed-row')).map((el) => el.textContent || '');
      const gutters = Array.from(document.querySelectorAll('.huge-shell .ed-gutter-row')).map((el) => parseInt(el.textContent || '0', 10));
      return { total: t.hugeTotalLines, rows: rows.length, lastGutter: gutters.length ? Math.max(...gutters) : 0, tail: rows.slice(-2).join(' | ') };
    });
    check('极速模式滚到文末仍显示末行', endInfo.rows > 0 && endInfo.lastGutter === endInfo.total && endInfo.tail.includes('川笺极速模式日志'), endInfo);
    const fillHuge = await appEval(() => {
      const card = document.querySelector('#editor-card').getBoundingClientRect();
      const mount = document.querySelector('#editor-mount').getBoundingClientRect();
      return mount.height / card.height;
    });
    check('极速模式编辑区填满卡片高度', fillHuge > 0.85, fillHuge.toFixed(2));
    await shot('12-huge-scrolled.png');

    // 大文件查找
    await win.keyboard.press('Control+f');
    await wait(win, 350);
    await win.keyboard.type('关键字=星河');
    await wait(win, 1800);
    const bigFind = await state();
    check('大文件流式查找有命中', bigFind.findOpen === true && bigFind.findTotal > 0, `命中=${bigFind.findTotal}`);
    await shot('13-huge-search.png');
    await win.keyboard.press('Escape');
    await wait(win, 250);

    console.log('\n[12] 无控制台错误与清理');
    const realErrors = consoleErrors.filter((e) => !/favicon|Autofill/i.test(e));
    check('渲染进程无未捕获错误', realErrors.length === 0, realErrors.join(' | ').slice(0, 500));
    await shot('14-final.png');
  } catch (err) {
    console.error('\nE2E 异常：', err);
    try { await shot('99-error.png'); } catch { /* ignore */ }
    try { console.log('state=', JSON.stringify(await state())); } catch { /* ignore */ }
    process.exitCode = 1;
  } finally {
    try { await app.evaluate(({ app: e }) => e.exit(0)); } catch { /* ignore */ }
    try { await app.close(); } catch { /* ignore */ }
    try { fs.rmSync(path.join(ART, 'huge-copy.log'), { force: true }); } catch { /* ignore */ }
  }

  const passed = results.filter((r) => r.ok).length;
  console.log(`\n===== E2E 汇总：${passed}/${results.length} 通过 =====`);
  if (results.some((r) => !r.ok)) {
    console.log('失败项：' + results.filter((r) => !r.ok).map((r) => r.name).join('；'));
  }
})().catch((e) => { console.error(e); process.exit(1); });
