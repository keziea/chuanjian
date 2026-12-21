'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const enc = require('../electron/services/encoding.cjs');
const { Store, mergeSettings, sanitizeTabId, DEFAULT_SETTINGS } = require('../electron/services/store.cjs');
const { HugeFileEngine, HUGE_THRESHOLD, EDITABLE_LIMIT, LINE_STRIDE } = require('../electron/services/fileEngine.cjs');

function tmpDir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cj-' + tag + '-'));
}

function waitDone(engine) {
  return new Promise((resolve) => {
    const prev = engine.hooks.onDone;
    engine.hooks.onDone = (info) => {
      if (typeof prev === 'function') prev(info);
      resolve(info);
    };
    engine.startIndex();
  });
}

test('编码：8 种编码往返 + BOM 探测 + 换行', () => {
  const text = '川笺 Chuanjian\n第二行 123';
  const samples = {
    utf8: text, 'utf8-bom': text, utf16le: text, utf16be: text,
    gb18030: '川笺测试\n第二行 123',
    big5: '川箋測試\n第二行 123',
    shift_jis: '日本語テスト\n第二行 123',
    'windows-1252': 'Café résumé\nSecond line 123',
  };
  for (const e of enc.ENCODINGS) {
    const sample = samples[e.id];
    const buf = enc.encodeText(sample, e.id);
    if (e.bom > 0) assert.deepEqual([...buf.subarray(0, e.bom)].length, e.bom);
    const decoded = enc.decodeBuffer(buf, e.id);
    assert.equal(decoded, sample, `roundtrip ${e.id}`);
  }
  assert.equal(enc.detectEncoding(enc.encodeText('hi', 'utf8-bom'), false).encoding, 'utf8-bom');
  assert.equal(enc.detectEncoding(enc.encodeText('hi', 'utf16le'), false).encoding, 'utf16le');
  assert.equal(enc.detectEncoding(enc.encodeText('hi', 'utf16be'), false).encoding, 'utf16be');
  assert.equal(enc.detectEncoding(Buffer.from('plain ascii', 'utf8'), false).encoding, 'utf8');
  const gb = enc.encodeText('中文编码探测测试', 'gb18030');
  assert.equal(enc.detectEncoding(gb, false).encoding, 'gb18030');
  const u16 = Buffer.from('no bom utf16 text sample', 'utf16le');
  assert.equal(enc.detectEncoding(u16, false).encoding, 'utf16le');
  assert.equal(enc.hasBinaryNul(Buffer.from([65, 0, 66]), 'utf8'), true);
  assert.equal(enc.hasBinaryNul(u16, 'utf16le'), false);
  assert.equal(enc.normalizeNewlines('a\r\nb\rc\n'), 'a\nb\nc\n');
  assert.equal(enc.toDiskNewlines('a\nb\n', 'CRLF'), 'a\r\nb\r\n');
  assert.equal(enc.toDiskNewlines('a\r\nb', 'LF'), 'a\nb');
  assert.equal(enc.decodeEolProbe(Buffer.from('a\r\nb\r\n'), 'utf8'), 'CRLF');
  assert.equal(enc.decodeEolProbe(Buffer.from('a\nb\n'), 'utf8'), 'LF');
  assert.equal(enc.languageFromName('a.md'), 'markdown');
  assert.equal(enc.languageFromName('a.txt'), 'plaintext');
  assert.equal(enc.languageFromName('a.unknown'), 'plaintext');
});

test('Store：设置合并夹取、原子写入、会话与草稿', () => {
  const dir = tmpDir('store');
  try {
    const store = new Store(dir);
    assert.deepEqual(store.getSettings(), DEFAULT_SETTINGS);
    const saved = store.saveSettings({ theme: 'night', fontSize: 999, lineHeight: 0.1, dailyGoal: 5, tabSize: 8 });
    assert.equal(saved.theme, 'night');
    assert.equal(saved.fontSize, 28);
    assert.equal(saved.lineHeight, 1.4);
    assert.equal(saved.dailyGoal, 200);
    assert.equal(saved.tabSize, 8);
    assert.equal(store.getSettings().theme, 'night');
    assert.equal(mergeSettings({ theme: 'bad', paperWidth: 'bad' }).theme, 'warm');
    assert.equal(mergeSettings({ paperWidth: 'bad' }).paperWidth, 'wide');
    assert.equal(store.resetSettings().theme, 'warm');

    const sess = store.saveSession({
      activeTabId: 'tab-a',
      sidebarTab: 'outline',
      tabs: [{
        id: 'tab-a', path: 'E:/x/a.txt', name: 'a.txt', dirty: true, encoding: 'gb18030', eol: 'CRLF',
        language: 'plaintext', wrap: true, previewOpen: true, cursor: { line: 3.7, col: 2.2 }, scrollTopRow: 9.9, draft: true, savedAt: 123,
      }],
    });
    assert.equal(sess.ok, true);
    const got = store.getSession();
    assert.equal(got.tabs.length, 1);
    assert.deepEqual(got.tabs[0].cursor, { line: 3, col: 2 });
    assert.equal(got.tabs[0].scrollTopRow, 9);
    assert.equal(got.tabs[0].eol, 'CRLF');
    assert.equal(got.activeTabId, 'tab-a');

    assert.equal(store.loadDraft('tab-a'), null);
    assert.equal(store.saveDraft('tab-a', '草稿内容\n第二行').ok, true);
    assert.equal(store.loadDraft('tab-a'), '草稿内容\n第二行');
    const boot = store.bootstrap({ maximized: true });
    assert.equal(boot.drafts['tab-a'], '草稿内容\n第二行');
    assert.equal(boot.window.maximized, true);
    assert.equal(boot.sessionRepaired, false);
    assert.throws(() => store.saveDraft('../evil', 'x'), /非法/);
    assert.throws(() => sanitizeTabId('a/b'), /非法/);

    // 清理孤儿草稿
    store.saveDraft('orphan-1', 'x');
    store.cleanupOrphanDrafts(['tab-a']);
    assert.equal(store.loadDraft('orphan-1'), null);
    assert.equal(store.loadDraft('tab-a'), '草稿内容\n第二行');
    store.clearDraft('tab-a');
    assert.equal(store.loadDraft('tab-a'), null);

    // 损坏 JSON 回退默认
    fs.writeFileSync(path.join(dir, 'settings.json'), '{broken');
    assert.equal(store.getSettings().theme, 'warm');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Store：最近文件、今日统计跨日归零', () => {
  const dir = tmpDir('store2');
  try {
    const store = new Store(dir);
    const files = [];
    for (let i = 0; i < 14; i++) {
      const f = path.join(dir, `f${i}.txt`);
      fs.writeFileSync(f, 'x' + i);
      files.push(f);
      store.addRecent(f);
    }
    const rec = store.getRecents();
    assert.equal(rec.length, 12);
    assert.equal(rec[0].name, 'f13.txt');
    // 重复打开会置顶不重复
    store.addRecent(files[5]);
    assert.equal(store.getRecents()[0].name, 'f5.txt');
    assert.equal(store.getRecents().filter((x) => x.name === 'f5.txt').length, 1);
    store.removeRecent(files[5]);
    assert.equal(store.getRecents().some((x) => x.name === 'f5.txt'), false);
    store.clearRecents();
    assert.equal(store.getRecents().length, 0);
    store.addRecent(path.join(dir, 'nope.txt'));
    assert.equal(store.getRecents().length, 0);

    const st = store.saveStats({ words: 1234, goal: 3000 });
    assert.equal(st.words, 1234);
    assert.equal(st.goal, 3000);
    assert.equal(store.getStats().words, 1234);
    // 写入昨天的统计 → 读取归零
    fs.writeFileSync(path.join(dir, 'stats.json'), JSON.stringify({ date: '2020-01-01', words: 999, goal: 3000 }));
    const reset = store.getStats();
    assert.equal(reset.words, 0);
    assert.equal(reset.goal, 3000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HugeFileEngine：首屏、后台稀疏索引、按行与按比例读取', async () => {
  const dir = tmpDir('huge');
  const total = 30000;
  const lines = [];
  for (let i = 0; i < total; i++) lines.push(`第 ${String(i).padStart(6, '0')} 行：川笺极速模式测试内容 hello world`);
  const file = path.join(dir, 'big.txt');
  fs.writeFileSync(file, lines.join('\n'), 'utf8');
  const size = fs.statSync(file).size;
  assert.ok(HUGE_THRESHOLD === 50331648 && EDITABLE_LIMIT === 134217728 && LINE_STRIDE === 128);

  const engine = new HugeFileEngine(file, { encoding: 'utf8', bomLength: 0, eol: 'LF', size, language: 'plaintext' }, {});
  try {
    assert.equal(engine.canLoadAll, true);
    const first = engine.firstLines(5);
    assert.deepEqual(first, lines.slice(0, 5));

    // 索引未完成时按比例读取应可用
    const fracPre = engine.readAtFraction(0.5, 3);
    assert.equal(fracPre.lines.length, 3);
    const done = await waitDone(engine);
    assert.equal(done.error, undefined);
    assert.equal(done.totalLines, total);
    assert.equal(done.checkpointsCount, Math.ceil(total / LINE_STRIDE));
    assert.equal(engine.complete, true);
    assert.equal(engine.progress, 1);

    assert.deepEqual(engine.readLinesByIndex(0, 5).lines, lines.slice(0, 5));
    assert.deepEqual(engine.readLinesByIndex(127, 4).lines, lines.slice(127, 131));
    assert.deepEqual(engine.readLinesByIndex(128, 4).lines, lines.slice(128, 132));
    assert.deepEqual(engine.readLinesByIndex(15000, 5).lines, lines.slice(15000, 15005));
    assert.deepEqual(engine.readLinesByIndex(total - 1, 3).lines, lines.slice(total - 1));
    // 命中缓存
    assert.equal(engine.readLinesByIndex(15000, 5), engine.readLinesByIndex(15000, 5));

    const mid = engine.readAtFraction(0.5, 5);
    assert.ok(mid.lines.length > 0);
    assert.ok(mid.lines.every((l) => /^第 \d{6} 行/.test(l)));
    const near = engine.readAtFraction(1, 3);
    assert.equal(near.atEnd, true);
    assert.ok(near.lines.length > 0);
  } finally {
    engine.close();
  }

  // 流式搜索
  const engine2 = new HugeFileEngine(file, { encoding: 'utf8', bomLength: 0, eol: 'LF', size, language: 'plaintext' }, {});
  try {
    const res = await engine2.startSearch('job-1', '第 012345 行', { regex: false, caseSensitive: true, wholeWord: false });
    assert.equal(res.ok, true);
    assert.equal(res.totalFound, 1);
    assert.equal(res.matches.length, 1);
    assert.equal(res.matches[0].startLine, 12345);
    assert.equal(res.matches[0].startCol, 0);
    const rx = await engine2.startSearch('job-2', 'hello\\s+world', { regex: true, caseSensitive: false, wholeWord: false });
    assert.equal(rx.ok, true);
    assert.equal(rx.totalFound, total);
    assert.equal(rx.matches[0].startLine, 0);
    assert.equal(rx.matches[0].startCol, lines[0].indexOf('hello'));
    const none = await engine2.startSearch('job-3', '不存在的词条XYZ', {});
    assert.equal(none.ok, true);
    assert.equal(none.totalFound, 0);
  } finally {
    engine2.close();
  }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 文件句柄延迟释放时忽略 */ }
});

test('HugeFileEngine：超长行截断与 UTF-16 支持', () => {
  const dir = tmpDir('huge2');
  try {
    const longLine = 'a'.repeat(20000);
    const text = longLine + '\n短行一\n短行二\n';
    const f16 = path.join(dir, 'u16.txt');
    const buf = enc.encodeText(text, 'utf16le');
    fs.writeFileSync(f16, buf);
    // 模拟探测结果（有 BOM）
    const det = enc.detectEncoding(buf.subarray(0, 65536), false);
    assert.equal(det.encoding, 'utf16le');
    const engine = new HugeFileEngine(f16, { encoding: 'utf16le', bomLength: det.bomLength, eol: 'LF', size: buf.length, language: 'plaintext' }, {});
    try {
      const fl = engine.firstLines(10);
      assert.equal(fl.length, 4);
      assert.equal(fl[0].length, 16384); // 单行显示上限
      assert.equal(fl[1], '短行一');
      assert.equal(fl[2], '短行二');
      assert.equal(fl[3], ''); // 末尾换行后的空行，与完整编辑通道一致
    } finally {
      engine.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});