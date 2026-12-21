'use strict';

/**
 * 川笺性能基准（可重复执行）：
 *   npm run bench
 *
 * 覆盖：
 *   1. 完整编辑通道：5 MiB / 40 MiB 中文 TXT 的读取 → 解码 → TextModel → 折行布局耗时；
 *   2. 极速只读通道：256 MiB / 1 GiB 合成日志的首屏、后台稀疏索引、随机视口读取 p50/p95、全文件流式搜索；
 *   3. 结果写入 tests/artifacts/bench-latest.json 与 bench-latest.md。
 *
 * 大文件写入系统临时目录，运行结束自动删除；数值受磁盘缓存影响，每次运行以实际输出为准。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const ART = path.join(ROOT, 'tests', 'artifacts');
const enc = require(path.join(ROOT, 'electron', 'services', 'encoding.cjs'));
const { HugeFileEngine } = require(path.join(ROOT, 'electron', 'services', 'fileEngine.cjs'));

function fmtMs(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  return ms >= 1000 ? (ms / 1000).toFixed(2) + ' s' : Math.round(ms) + ' ms';
}
function fmtMiB(bytes) { return (bytes / 1048576).toFixed(1) + ' MiB'; }
function q(sorted, p) { return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]; }

function loadCore() {
  const out = path.join(ART, 'core.bundle.cjs');
  fs.mkdirSync(ART, { recursive: true });
  esbuild.buildSync({
    entryPoints: [path.join(ROOT, 'tests', 'core-entry.ts')],
    bundle: true, format: 'cjs', platform: 'node', outfile: out, logLevel: 'silent',
  });
  return require(out);
}

// ---------- 1. 完整编辑通道 ----------

function benchFull(core, label, targetBytes) {
  const line = '　　夜色压着青石长街，药铺檐下的灯笼被风推得轻轻打旋。第 %d 次敲更声从巷口传来，陈皮把最后一味药材归进抽屉，指尖还留着微苦的香气。\n';
  const parts = [];
  let bytes = 0, i = 0;
  while (bytes < targetBytes) { const s = line.replace('%d', String(++i)); parts.push(s); bytes += Buffer.byteLength(s, 'utf8'); }
  const buf = Buffer.from(parts.join(''), 'utf8');
  const total = buf.length;
  const t0 = performance.now();
  const det = enc.detectEncoding(buf.subarray(0, 65536), total > 65536);
  const probes = buf.subarray(0, 262144);
  const eol = enc.decodeEolProbe(probes, det.encoding);
  const text = enc.normalizeNewlines(enc.decodeBuffer(buf, det.encoding));
  const tDecode = performance.now() - t0;
  const t1 = performance.now();
  const model = new core.textModel.TextModel(text);
  const tModel = performance.now() - t1;
  const t2 = performance.now();
  const layout = new core.layout.VirtualLayout();
  layout.rebuild(model.lines, 1060, false, 4, 8.5);
  const tLayoutNoWrap = performance.now() - t2;
  const t3 = performance.now();
  const layoutWrap = new core.layout.VirtualLayout();
  layoutWrap.rebuild(model.lines, 1060, true, 4, 8.5);
  const tLayoutWrap = performance.now() - t3;
  const tTotal = tDecode + tModel + tLayoutNoWrap;
  return {
    kind: 'full', label, sizeBytes: total, sizeText: fmtMiB(total), lines: model.lineCount,
    encoding: det.encoding, eol,
    readDecodeMs: +tDecode.toFixed(1), modelMs: +tModel.toFixed(1), layoutNoWrapMs: +tLayoutNoWrap.toFixed(1),
    layoutWrapMs: +tLayoutWrap.toFixed(1), rowsAfterWrap: layoutWrap.totalRows,
    totalOpenMs: +tTotal.toFixed(1),
  };
}

// ---------- 2. 极速只读通道 ----------

function makeHugeFile(dir, sizeBytes) {
  const file = path.join(dir, `bench-${(sizeBytes / 1048576) | 0}mb.log`);
  const fd = fs.openSync(file, 'w');
  let g = 0;
  const chunkTarget = 8 * 1024 * 1024;
  let written = 0;
  while (written < sizeBytes) {
    const parts = [];
    let bytes = 0;
    while (bytes < chunkTarget) {
      const s = `[2026-12-21 ${String(8 + (Math.floor(g / 360000) % 12)).padStart(2, '0')}:${String(Math.floor(g / 6000) % 60).padStart(2, '0')}:${String(Math.floor(g / 100) % 60).padStart(2, '0')}] ${g % 97 === 0 ? 'ERROR' : 'INFO '} 川笺基准日志 第 ${String(g).padStart(9, '0')} 行 模块=engine 状态=ok 关键字=星河 payload=${(g * 2654435761 % 100000).toString(36).padStart(4, '0')}\n`;
      parts.push(s); bytes += Buffer.byteLength(s, 'utf8'); g++;
    }
    let chunk = Buffer.from(parts.join(''), 'utf8');
    if (written + chunk.length > sizeBytes) chunk = chunk.subarray(0, sizeBytes - written);
    fs.writeSync(fd, chunk);
    written += chunk.length;
  }
  fs.closeSync(fd);
  return file;
}

function waitDone(engine) {
  return new Promise((resolve) => {
    engine.hooks.onDone = (info) => resolve(info);
    engine.startIndex();
  });
}

async function benchHuge(dir, label, sizeBytes) {
  const file = makeHugeFile(dir, sizeBytes);
  const size = fs.statSync(file).size;
  const t0 = performance.now();
  const fd = fs.openSync(file, 'r');
  const sample = Buffer.allocUnsafe(Math.min(65536, size));
  fs.readSync(fd, sample, 0, sample.length, 0);
  fs.closeSync(fd);
  const det = enc.detectEncoding(sample, size > sample.length);
  const probe = Buffer.allocUnsafe(Math.min(262144, size));
  const pfd = fs.openSync(file, 'r');
  fs.readSync(pfd, probe, 0, probe.length, 0);
  fs.closeSync(pfd);
  const eol = enc.decodeEolProbe(probe, det.encoding);
  const engine = new HugeFileEngine(file, { encoding: det.encoding, bomLength: det.bomLength, eol, size, language: 'log' }, {});
  const first = engine.firstLines(80);
  const firstScreenMs = performance.now() - t0;

  const tIdx = performance.now();
  const done = await waitDone(engine);
  const indexWallMs = performance.now() - tIdx;
  const totalLines = done.totalLines;

  // 随机视口读取（避开缓存热点的均匀分布）
  const seeks = [];
  const startTimes = [];
  let seed = 1234567;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let k = 0; k < 150; k++) {
    const line = Math.floor(rnd() * Math.max(1, totalLines - 100));
    const s = performance.now();
    const res = engine.readLinesByIndex(line, 40);
    seeks.push(performance.now() - s);
    if (!res.lines.length) throw new Error('empty viewport');
  }
  const sorted = seeks.slice().sort((a, b) => a - b);
  const seekP50 = q(sorted, 0.5), seekP95 = q(sorted, 0.95), seekMax = sorted[sorted.length - 1];

  // 全文件流式搜索（普通关键词，统计全部命中）
  const search = await engine.startSearch('bench', '关键字=星河', { regex: false, caseSensitive: true, wholeWord: false });
  engine.close();

  const throughput = (size / 1048576) / (indexWallMs / 1000);
  return {
    kind: 'huge', label, sizeBytes: size, sizeText: fmtMiB(size), encoding: det.encoding, eol,
    firstScreenMs: +firstScreenMs.toFixed(1), firstScreenLines: first.length,
    indexWallMs: +indexWallMs.toFixed(1), indexEngineMs: done.elapsedMs ?? null, totalLines, throughputMiBs: +throughput.toFixed(0),
    seekP50Ms: +seekP50.toFixed(2), seekP95Ms: +seekP95.toFixed(2), seekMaxMs: +seekMax.toFixed(2),
    searchOk: !!search.ok, searchMs: search.elapsedMs ?? null, searchFound: search.totalFound,
    searchThroughputMiBs: search.ok && search.elapsedMs > 0 ? +((size / 1048576) / (search.elapsedMs / 1000)).toFixed(0) : null,
    file,
  };
}

async function main() {
  fs.mkdirSync(ART, { recursive: true });
  const core = loadCore();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-bench-'));
  const results = { generatedAt: new Date().toISOString(), node: process.version, cpus: os.cpus()[0] ? os.cpus()[0].model : 'unknown', full: [], huge: [] };
  try {
    console.log('── 完整编辑通道 ──');
    for (const [label, bytes] of [['5 MiB 中文 TXT', 5 * 1024 * 1024], ['40 MiB 中文 TXT', 40 * 1024 * 1024]]) {
      const r = benchFull(core, label, bytes);
      delete r.kind; results.full.push(r);
      console.log(`${label}: ${r.sizeText} / ${r.lines} 行 / 解码 ${fmtMs(r.readDecodeMs)} / TextModel ${fmtMs(r.modelMs)} / 不折行布局 ${fmtMs(r.layoutNoWrapMs)} / 合计打开 ${fmtMs(r.totalOpenMs)}；自动换行额外 ${fmtMs(r.layoutWrapMs)} → ${r.rowsAfterWrap} 视觉行`);
    }
    console.log('\n── 极速只读通道 ──');
    for (const [label, bytes] of [['256 MiB 日志', 256 * 1024 * 1024], ['1 GiB 日志', 1024 * 1024 * 1024]]) {
      const r = await benchHuge(dir, label, bytes);
      delete r.kind; results.huge.push(r);
      console.log(`${label}: ${r.sizeText} / ${r.totalLines} 行`);
      console.log(`  首屏 ${fmtMs(r.firstScreenMs)}（${r.firstScreenLines} 行）；索引 ${fmtMs(r.indexWallMs)}（吞吐 ${r.throughputMiBs} MiB/s）；视口 p50 ${r.seekP50Ms}ms / p95 ${r.seekP95Ms}ms / max ${r.seekMaxMs}ms；搜索 ${fmtMs(r.searchMs)}（命中 ${r.searchFound}，${r.searchThroughputMiBs} MiB/s）`);
    }
  } finally {
    for (const h of results.huge) { try { fs.rmSync(h.file, { force: true }); } catch { /* ignore */ } }
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  for (const h of results.huge) delete h.file;
  fs.writeFileSync(path.join(ART, 'bench-latest.json'), JSON.stringify(results, null, 2), 'utf8');

  const lines = [];
  lines.push('# 川笺基准实测（自动生成）');
  lines.push('');
  lines.push(`- 生成时间：${results.generatedAt}`);
  lines.push(`- 环境：${results.cpus}，Node ${results.node}`);
  lines.push('');
  lines.push('| 场景 | 文件 | 行数 | 首屏/打开 | 索引 | 索引吞吐 | 视口 p50 / p95 | 搜索 |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const r of results.full) {
    lines.push(`| ${r.label}（完整编辑） | ${r.sizeText} | ${r.lines} | ${fmtMs(r.totalOpenMs)}（含解码 ${fmtMs(r.readDecodeMs)}、模型 ${fmtMs(r.modelMs)}、布局 ${fmtMs(r.layoutNoWrapMs)}） | — | — | 自动换行布局 ${fmtMs(r.layoutWrapMs)}（${r.rowsAfterWrap} 行） | — |`);
  }
  for (const r of results.huge) {
    lines.push(`| ${r.label}（极速只读） | ${r.sizeText} | ${r.totalLines} | ${fmtMs(r.firstScreenMs)} | ${fmtMs(r.indexWallMs)} | ${r.throughputMiBs} MiB/s | ${r.seekP50Ms} ms / ${r.seekP95Ms} ms | ${fmtMs(r.searchMs)}，命中 ${r.searchFound}（${r.searchThroughputMiBs} MiB/s） |`);
  }
  lines.push('');
  lines.push('> 说明：由 `npm run bench` 实测生成；数值为单次运行参考，受本机磁盘缓存与 CPU 影响。');
  fs.writeFileSync(path.join(ART, 'bench-latest.md'), lines.join('\n') + '\n', 'utf8');
  console.log('\n已写入 tests/artifacts/bench-latest.md');
}

main().catch((err) => { console.error(err); process.exit(1); });