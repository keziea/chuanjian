'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tests', 'artifacts', 'core.bundle.cjs');
fs.mkdirSync(path.dirname(OUT), { recursive: true });
esbuild.buildSync({
  entryPoints: [path.join(__dirname, 'core-entry.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile: OUT,
  logLevel: 'silent',
});
const core = require(OUT);
const { textModel, layout, textTools, wordCount, outline, languages, settings, themes, highlighter, previewers, tab, constants } = core;

test('TextModel：编辑、撤销、重做与总字符数', () => {
  const m = new textModel.TextModel('第一行\n第二行\n第三行');
  assert.equal(m.lineCount, 3);
  assert.equal(m.totalChars, 9); // 不计换行符
  assert.equal(m.length, 11);
  const res = m.applyEdit(0, 3, 1, 0, '，插入\n');
  assert.equal(m.lineAt(0), '第一行，插入');
  assert.equal(m.lineAt(1), '第二行');
  assert.equal(res.lineDelta, 0);
  assert.equal(res.endLine, 1);
  assert.equal(res.endCol, 0);
  assert.equal(m.lineCount, 3);
  assert.equal(m.totalChars, 12);
  assert.equal(m.length, 14);
  assert.equal(m.version, 1);
  assert.ok(m.canUndo());
  const u = m.undo();
  assert.ok(u && u.changed);
  assert.equal(m.lineAt(0), '第一行');
  assert.equal(m.lineCount, 3);
  assert.equal(m.totalChars, 9);
  assert.equal(m.length, 11);
  assert.ok(m.canRedo());
  m.redo();
  assert.equal(m.lineAt(0), '第一行，插入');
  assert.equal(m.lineCount, 3);
  assert.equal(m.length, m.getText().length);
});

test('TextModel：批量替换为单步撤销组', () => {
  const m = new textModel.TextModel('foo bar foo\nbaz foo');
  const text = m.getText();
  const edits = [];
  let idx = 0;
  for (;;) {
    const i = text.indexOf('foo', idx);
    if (i < 0) break;
    const p = m.posAtOffset(i);
    const pe = m.posAtOffset(i + 3);
    edits.push({ startLine: p.line, startCol: p.col, endLine: pe.line, endCol: pe.col, replacement: '川' });
    idx = i + 3;
  }
  assert.equal(edits.length, 3);
  m.applyEditsGrouped(edits, { line: 0, col: 0 }, { line: 0, col: 0 });
  assert.equal(m.getText(), '川 bar 川\nbaz 川');
  m.undo();
  assert.equal(m.getText(), 'foo bar foo\nbaz foo');
  m.redo();
  assert.equal(m.getText(), '川 bar 川\nbaz 川');
});

test('VirtualLayout：折行、像素定位与增量更新一致', () => {
  layout.setCharMeasurer(null);
  const lines = ['', '这是一段很长的中文文本用来测试自动换行是否正常工作', 'hello world foo bar baz qux', '短行'];
  const L = new layout.VirtualLayout();
  L.rebuild(lines, 120, true, 4, 8);
  assert.equal(L.wrap, true);
  assert.ok(L.totalRows > lines.length);
  // 每个视觉行都覆盖全部字符
  for (let li = 0; li < lines.length; li++) {
    const s = L.lineRowStart[li], e = L.lineRowStart[li + 1];
    let covered = 0;
    for (let r = s; r < e; r++) {
      const row = L.rows[r];
      assert.equal(row.line, li);
      assert.equal(row.start, covered);
      covered = row.end;
    }
    assert.equal(covered, lines[li].length);
  }
  const pos = L.posFromX(1, 10, lines);
  assert.equal(pos.line, 1);
  const x = L.xOfPos({ line: 1, col: 4 }, lines);
  assert.ok(x > 0 && x <= 120);
  const p2 = L.posFromX(1, x, lines);
  assert.equal(p2.line, 1);
  assert.ok(Math.abs(p2.col - 4) <= 1);

  // 增量 applyEdit 与全量 rebuild 结果一致
  const inserted = ['这是一段很长的中文文本用来测试自动换行是否正常工作', '新插入的一行', 'x'.repeat(60)];
  L.applyEdit(1, 1, inserted);
  const afterLines = ['', ...inserted, 'hello world foo bar baz qux', '短行'];
  const full = new layout.VirtualLayout();
  full.rebuild(afterLines, 120, true, 4, 8);
  assert.deepEqual(L.rows, full.rows);
  assert.deepEqual(L.lineRowStart, full.lineRowStart);
  assert.equal(L.totalRows, full.totalRows);
});

test('textTools：文本工具全量', () => {
  assert.equal(textTools.upperCase('abc中文').text, 'ABC中文');
  assert.equal(textTools.lowerCase('AbC').text, 'abc');
  assert.equal(textTools.titleCase("hello WORLD it's ok").text, "Hello World It's Ok");
  assert.equal(textTools.sortLinesAsc('b\na\nc').text, 'a\nb\nc');
  assert.equal(textTools.sortLinesDesc('b\na\nc').text, 'c\nb\na');
  assert.equal(textTools.dedupeLines('a\nb\na\nc\nb').text, 'a\nb\nc');
  assert.equal(textTools.removeEmptyLines('a\n\n  \nb').text, 'a\nb');
  assert.equal(textTools.trimTrailingSpaces('a  \nb\t\nc ').text, 'a\nb\nc');
  assert.equal(textTools.formatJson('{"a":1,"b":[2,3]}').text, '{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}');
  assert.equal(textTools.minifyJson('{ "a" : 1 }').text, '{"a":1}');
  assert.throws(() => textTools.formatJson('{bad'), /JSON 解析失败/);
  const enc = textTools.base64Encode('川笺·Hello').text;
  assert.equal(textTools.base64Decode(enc).text, '川笺·Hello');
  assert.throws(() => textTools.base64Decode('!!!'), /Base64/);
  const dt = textTools.insertDateTime('', new Date(2026, 11, 21, 9, 5)).text;
  assert.equal(dt, '2026-12-21 09:05');
  assert.equal(textTools.TOOL_FUNCTIONS.upper('a').text, 'A');
});

test('wordCount / outline', () => {
  assert.equal(wordCount.countWords('你好，world hello 123'), 5);
  assert.equal(wordCount.countWords(''), 0);
  const st = wordCount.analyzeText('第一段 abc def\n\n第二段');
  assert.equal(st.lines >= 2, true);
  assert.equal(st.paragraphs, 2);
  assert.equal(st.words, 8);
  const md = ['# 标题一', '正文', '## 小节 A', '### 三级 `code`'].join('\n');
  const o1 = outline.extractOutline(md.split('\n'), 'markdown');
  assert.deepEqual(o1.map((x) => [x.line, x.level, x.text]), [[0, 1, '标题一'], [2, 2, '小节 A'], [3, 3, '三级 code']]);
  const txt = ['序章 起点', '正文内容', '第一章 初遇', '  第二章 风起  ', '不是章节的一大段文字'.repeat(10)].join('\n');
  const o2 = outline.extractOutline(txt.split('\n'), 'plaintext');
  assert.deepEqual(o2.map((x) => x.line), [0, 2, 3]);
  assert.equal(outline.extractOutline(md.split('\n'), 'json').length, 0);
});

test('languages / settings / themes / tab / constants', () => {
  assert.equal(languages.detectLanguage('a.txt'), 'plaintext');
  assert.equal(languages.detectLanguage('a.md'), 'markdown');
  assert.equal(languages.detectLanguage('a.json'), 'json');
  assert.equal(languages.detectLanguage('a.html'), 'html');
  assert.equal(languages.detectLanguage('a.csv'), 'csv');
  assert.equal(languages.detectLanguage('noext', '<!doctype html><html>'), 'html');
  assert.equal(languages.previewKind('plaintext'), 'txt');
  assert.equal(languages.previewKind('markdown'), 'markdown');
  assert.equal(languages.previewKind('javascript'), null);
  assert.equal(languages.supportsOutline('plaintext'), true);
  assert.equal(languages.defaultWrapFor('json', true), false);

  const s = settings.normalizeSettings({ theme: 'night', fontSize: 99, lineHeight: 'x', tabSize: 3, dailyGoal: 99999 });
  assert.equal(s.theme, 'night');
  assert.equal(s.fontSize, 28);
  assert.equal(s.lineHeight, 1.9);
  assert.equal(s.tabSize, 4);
  assert.equal(s.dailyGoal, 20000);
  assert.equal(settings.normalizeSettings(null).theme, 'warm');
  assert.equal(new Set(themes.THEMES.map((t) => t.id)).size, 6);
  assert.equal(themes.getTheme('warm').paper, '#faf3e6');

  const id = tab.newTabId();
  assert.match(id, /^tab-[A-Za-z0-9-]+$/);
  assert.equal(tab.formatSize(1536), '1.5 KB');
  assert.equal(constants.HUGE_THRESHOLD, 48 * 1024 * 1024);
  assert.equal(constants.EDITABLE_LIMIT, 128 * 1024 * 1024);
});

test('highlighter / previewers', () => {
  const t1 = highlighter.highlightSegment('const a = "hi"; // c', 'javascript');
  assert.ok(t1.some((t) => t.cls === 'k'));
  assert.ok(t1.some((t) => t.cls === 's'));
  assert.ok(t1.some((t) => t.cls === 'c'));
  const t2 = highlighter.highlightSegment('{"a": "v", "n": 1}', 'json');
  assert.ok(t2.some((t) => t.cls === 'k')); // 键名
  assert.ok(t2.some((t) => t.cls === 's')); // 字符串值
  assert.ok(t2.some((t) => t.cls === 'n'));
  assert.equal(t1.map((t) => t.text).join(''), 'const a = "hi"; // c');

  const md = previewers.renderMarkdown('# Hi\n\n<script>alert(1)</script>\n\n![图](http://x/y.png)');
  assert.equal(md.kind, 'html');
  assert.ok(!/<script/i.test(md.html));
  assert.ok(md.html.includes('md-img-ph'));
  const html = previewers.renderHtmlPreview('<h1>Hello</h1>', { bg: '#fff', ink: '#000', accent: '#f00', line: '#eee', codeBg: '#f5f5f5' });
  assert.equal(html.kind, 'iframe');
  assert.ok(html.html.includes("default-src 'none'"));
  assert.ok(html.html.includes('<h1>Hello</h1>'));
  const json = previewers.renderJsonPreview('{"a":[1,2]}', 'json');
  assert.equal(json.kind, 'json');
  assert.ok(json.html.includes('tk-n'));
  const bad = previewers.renderJsonPreview('{x}', 'json');
  assert.equal(bad.kind, 'error');
  const jsonc = previewers.renderJsonPreview('{\n // 注释\n "a": 1\n}', 'jsonc');
  assert.equal(jsonc.kind, 'json');
  const csv = previewers.renderTablePreview('name,note\n"张,三","说 ""好"""\n李四,ok', ',', 'CSV');
  assert.equal(csv.kind, 'table');
  assert.deepEqual(csv.headers, ['name', 'note']);
  assert.deepEqual(csv.rows[0], ['张,三', '说 "好"']);
  assert.deepEqual(csv.rows[1], ['李四', 'ok']);
  const txt = previewers.renderTxtPreview('第一章 开始\n正文一\n\n第二段');
  assert.equal(txt.kind, 'html');
  assert.ok(txt.html.includes('txt-chapter'));
  const msg = previewers.renderPreview('unknown', 'x');
  assert.equal(msg.kind, 'message');
});