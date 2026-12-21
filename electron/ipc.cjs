'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ipcMain, dialog, clipboard, shell, app } = require('electron');
const enc = require('./services/encoding.cjs');
const {
  HugeFileEngine,
  HUGE_THRESHOLD,
  EDITABLE_LIMIT,
  LINE_STRIDE,
} = require('./services/fileEngine.cjs');

const OPEN_FILTERS = [
  {
    name: '文本文件',
    extensions: [
      'txt', 'text', 'md', 'markdown', 'json', 'jsonc', 'jsonl', 'xml', 'html', 'htm', 'css', 'scss',
      'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'yaml', 'yml', 'csv', 'tsv', 'log', 'ini', 'cfg', 'conf',
      'toml', 'env', 'py', 'sql', 'sh', 'bat', 'ps1',
    ],
  },
  { name: '所有文件', extensions: ['*'] },
];
const SAVE_FILTERS = [
  { name: '纯文本 (*.txt)', extensions: ['txt'] },
  { name: 'Markdown (*.md)', extensions: ['md'] },
  { name: 'JSON (*.json)', extensions: ['json'] },
  { name: '所有文件 (*.*)', extensions: ['*'] },
];

function bomLenFor(sample, encoding) {
  if (!sample || !sample.length) return 0;
  if (sample.length >= 3 && sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf) return 3;
  if (sample.length >= 2 && sample[0] === 0xff && sample[1] === 0xfe) return 2;
  if (sample.length >= 2 && sample[0] === 0xfe && sample[1] === 0xff) return 2;
  return 0;
}

function readSample(filePath, size) {
  const len = Math.min(65536, Math.max(0, size));
  if (len === 0) return Buffer.alloc(0);
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(len);
    const n = fs.readSync(fd, buf, 0, len, 0);
    return n === len ? buf : buf.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}

function atomicWrite(filePath, buffer) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  const tmp = path.join(dir, `.${base}.cj-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.tmp`);
  let fd = null;
  try {
    fd = fs.openSync(tmp, 'w');
    let offset = 0;
    while (offset < buffer.length) {
      offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmp, filePath);
  } catch (err) {
    if (fd != null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
}

function registerIpc({ getWindow, store, launchPathsRef }) {
  const registry = new Map();
  const selfWrites = new Map(); // path -> timestamp until
  const hooks = {
    onProgress(payload) {
      send('evt:hugeIndexProgress', payload);
    },
    onDone(payload) {
      const rec = payload && payload.docId ? registry.get(payload.docId) : null;
      if (rec && rec.mode === 'huge' && payload.totalLines) {
        rec.totalLines = payload.totalLines;
        rec.charCount = payload.charCount;
        rec.longestLineBytes = payload.longestLineBytes;
      }
      send('evt:hugeIndexDone', payload);
    },
    onSearchProgress(payload) {
      send('evt:hugeSearchProgress', payload);
    },
  };

  function send(channel, payload) {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send(channel, payload);
      } catch {
        // 窗口关闭中，忽略
      }
    }
  }

  function closeRecord(docId) {
    const rec = registry.get(docId);
    if (!rec) return;
    if (rec.engine) {
      try { rec.engine.close(); } catch { /* ignore */ }
    }
    registry.delete(docId);
  }

  function closeAll() {
    for (const id of [...registry.keys()]) closeRecord(id);
  }

  function openDocument(payload) {
    const p = payload && payload.path ? path.resolve(String(payload.path)) : '';
    if (!p) throw new Error('未提供文件路径');
    let st;
    try {
      st = fs.statSync(p);
    } catch (err) {
      const e = new Error('无法打开文件：文件不存在或无法访问（' + (err.code || 'ERR') + '）');
      e.code = 'ENOENT';
      throw e;
    }
    if (!st.isFile()) {
      const e = new Error('只能打开文件，不能打开文件夹');
      e.code = 'EISDIR';
      throw e;
    }

    const sample = readSample(p, st.size);
    const requested = payload.encoding ? String(payload.encoding) : null;
    const detected = requested
      ? { encoding: enc.getEncoding(requested).id, bomLength: bomLenFor(sample, requested) }
      : enc.detectEncoding(sample, st.size > sample.length);

    if (enc.hasBinaryNul(sample, detected.encoding)) {
      const e = new Error('这是二进制文件，川笺仅支持编辑文本文件');
      e.code = 'BINARY_FILE';
      throw e;
    }
    const eol = enc.decodeEolProbe(sample, detected.encoding);
    const language = enc.languageFromName(p);
    const docId = 'd-' + crypto.randomUUID();
    const name = path.basename(p);

    if (st.size > HUGE_THRESHOLD) {
      const engine = new HugeFileEngine(
        p,
        { encoding: detected.encoding, bomLength: detected.bomLength, eol, size: st.size, language },
        hooks
      );
      engine.docId = docId;
      let firstLines = [];
      try {
        firstLines = engine.firstLines(80);
      } catch (err) {
        engine.close();
        throw err;
      }
      registry.set(docId, {
        docId, mode: 'huge', engine, path: p, name, size: st.size, mtimeMs: st.mtimeMs,
        encoding: detected.encoding, eol, language,
      });
      engine.startIndex();
      return {
        doc: { docId, path: p, name, size: st.size, mode: 'huge', encoding: detected.encoding, eol, language, mtimeMs: st.mtimeMs },
        huge: {
          docId,
          firstLines,
          lineCount: null,
          charCount: 0,
          longestLineBytes: 0,
          progress: 0,
          editableLimit: EDITABLE_LIMIT,
          canLoadAll: engine.canLoadAll,
        },
      };
    }

    let buffer;
    try {
      buffer = fs.readFileSync(p);
    } catch (err) {
      const e = new Error('读取文件失败：' + (err.message || err.code || '未知错误'));
      e.code = err.code || 'EREAD';
      throw e;
    }
    let text;
    try {
      text = enc.normalizeNewlines(enc.decodeBuffer(buffer, detected.encoding));
    } catch (err) {
      const e = new Error('无法按 ' + detected.encoding + ' 解码该文件：' + (err.message || '未知错误'));
      e.code = 'DECODE_FAILED';
      throw e;
    }
    registry.set(docId, {
      docId, mode: 'full', engine: null, path: p, name, size: st.size, mtimeMs: st.mtimeMs,
      encoding: detected.encoding, eol, language,
    });
    return {
      doc: { docId, path: p, name, size: st.size, mode: 'full', encoding: detected.encoding, eol, language, mtimeMs: st.mtimeMs },
      text,
    };
  }

  function requireHuge(docId) {
    const rec = registry.get(docId);
    if (!rec || !rec.engine || rec.mode !== 'huge') {
      const e = new Error('大文件会话已关闭或不存在，请重新打开文件');
      e.code = 'NO_HUGE_DOC';
      throw e;
    }
    return rec;
  }

  // ---------- 窗口 ----------
  ipcMain.handle('win:minimize', () => {
    const win = getWindow();
    if (win) win.minimize();
  });
  ipcMain.handle('win:toggleMaximize', () => {
    const win = getWindow();
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('win:isMaximized', () => {
    const win = getWindow();
    return !!(win && win.isMaximized());
  });
  ipcMain.handle('win:forceClose', () => {
    const win = getWindow();
    if (win) {
      app.__cjAllowClose = true;
      win.close();
    }
    return true;
  });
  ipcMain.handle('win:setFullscreen', (_e, flag) => {
    const win = getWindow();
    if (!win) return false;
    win.setFullScreen(!!flag);
    return win.isFullScreen();
  });

  // 关闭请求仅由 main.cjs 的 close 事件拦截后发 evt:beforeClose；渲染端主动点关闭走 win:close
  ipcMain.handle('win:close', () => {
    const win = getWindow();
    if (win) win.close();
  });

  // ---------- 对话框 ----------
  ipcMain.handle('dialog:openFiles', async () => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win, {
      title: '打开文本文件',
      properties: ['openFile', 'multiSelections'],
      filters: OPEN_FILTERS,
    });
    return res.canceled ? [] : res.filePaths;
  });
  ipcMain.handle('dialog:saveAs', async (_e, payload) => {
    const win = getWindow();
    const p = payload || {};
    const defaultPath = p.defaultPath || path.join(app.getPath('documents'), p.defaultName || '未命名.txt');
    const res = await dialog.showSaveDialog(win, {
      title: '另存为',
      defaultPath,
      filters: SAVE_FILTERS,
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    });
    return res.canceled || !res.filePath ? null : res.filePath;
  });

  // ---------- 文档 ----------
  ipcMain.handle('doc:open', (_e, payload) => openDocument(payload || {}));
  ipcMain.handle('doc:close', (_e, payload) => {
    closeRecord(payload && payload.docId);
    return { ok: true };
  });
  ipcMain.handle('doc:reveal', (_e, payload) => {
    const p = payload && payload.path;
    if (!p) return { ok: false };
    shell.showItemInFolder(path.resolve(String(p)));
    return { ok: true };
  });
  ipcMain.handle('doc:save', (_e, payload) => {
    const p = payload || {};
    if (!p.path) throw new Error('缺少保存路径');
    const target = path.resolve(String(p.path));
    const eol = p.eol === 'CRLF' ? 'CRLF' : 'LF';
    const encoding = enc.getEncoding(p.encoding || 'utf8').id;
    const text = enc.toDiskNewlines(String(p.text == null ? '' : p.text), eol);
    const buffer = enc.encodeText(text, encoding);
    try {
      atomicWrite(target, buffer);
    } catch (err) {
      const e = new Error('保存失败：' + (err.message || err.code || '未知错误'));
      e.code = err.code || 'EWRITE';
      throw e;
    }
    const st = fs.statSync(target);
    selfWrites.set(target.toLowerCase(), Date.now() + 1800);
    const rec = p.docId ? registry.get(p.docId) : null;
    if (rec) {
      if (rec.path !== target) {
        rec.path = target;
        rec.name = path.basename(target);
        rec.language = enc.languageFromName(target);
        if (rec.engine) rec.engine.path = target;
      }
      rec.size = st.size;
      rec.mtimeMs = st.mtimeMs;
      rec.encoding = encoding;
      rec.eol = eol;
    } else if (p.docId) {
      // 新建的未命名文档首次保存：登记到会话表，使外部修改轮询与后续编码重读生效
      registry.set(String(p.docId), {
        docId: String(p.docId), mode: 'full', engine: null, path: target, name: path.basename(target),
        size: st.size, mtimeMs: st.mtimeMs, encoding, eol, language: enc.languageFromName(target),
      });
    }
    return { path: target, size: st.size, mtimeMs: st.mtimeMs };
  });

  // 兼容文档中的 readEncoding 名称：按指定编码读取全文（不创建会话）
  ipcMain.handle('doc:readEncoding', (_e, payload) => {
    const p = payload && payload.path ? path.resolve(String(payload.path)) : '';
    if (!p) throw new Error('未提供文件路径');
    const st = fs.statSync(p);
    const sample = readSample(p, st.size);
    const encoding = enc.getEncoding(payload.encoding || 'utf8').id;
    const text = enc.normalizeNewlines(enc.decodeBuffer(fs.readFileSync(p), encoding));
    return { text, encoding, eol: enc.decodeEolProbe(sample, encoding), size: st.size };
  });

  // ---------- 极速模式 ----------
  ipcMain.handle('huge:readViewport', (_e, payload) => {
    const p = payload || {};
    const rec = requireHuge(p.docId);
    return rec.engine.readLinesByIndex(p.startLine, p.count);
  });
  ipcMain.handle('huge:readFraction', (_e, payload) => {
    const p = payload || {};
    const rec = requireHuge(p.docId);
    return rec.engine.readAtFraction(p.fraction, p.count);
  });
  ipcMain.handle('huge:loadAll', (_e, payload) => {
    const p = payload || {};
    const rec = requireHuge(p.docId);
    if (rec.engine.size > EDITABLE_LIMIT) {
      const e = new Error('超过 128 MiB 的文件为保证不卡顿仅支持极速查看');
      e.code = 'TOO_LARGE';
      throw e;
    }
    const buffer = fs.readFileSync(rec.path);
    const text = enc.normalizeNewlines(enc.decodeBuffer(buffer, rec.encoding));
    const st = fs.statSync(rec.path);
    rec.engine.close();
    rec.engine = null;
    rec.mode = 'full';
    rec.size = st.size;
    rec.mtimeMs = st.mtimeMs;
    return { text, size: st.size, mtimeMs: st.mtimeMs };
  });
  ipcMain.handle('huge:search', (_e, payload) => {
    const p = payload || {};
    const rec = requireHuge(p.docId);
    return rec.engine.startSearch(p.jobId, p.query, p.options || {});
  });
  ipcMain.handle('huge:cancelSearch', (_e, payload) => {
    const rec = registry.get(payload && payload.docId);
    if (rec && rec.engine) rec.engine.cancelSearch();
    return { ok: true };
  });

  // ---------- 存储 ----------
  ipcMain.handle('store:bootstrap', () => store.bootstrap(store.getWindowState()));
  ipcMain.handle('store:saveSettings', (_e, settings) => store.saveSettings(settings));
  ipcMain.handle('store:resetSettings', () => store.resetSettings());
  ipcMain.handle('store:saveSession', (_e, session) => store.saveSession(session));
  ipcMain.handle('store:saveDraft', (_e, payload) => store.saveDraft(payload && payload.tabId, payload && payload.text));
  ipcMain.handle('store:clearDraft', (_e, payload) => store.clearDraft(payload && payload.tabId));
  ipcMain.handle('store:saveStats', (_e, stats) => store.saveStats(stats));
  ipcMain.handle('recents:add', (_e, payload) => store.addRecent(payload && payload.path));
  ipcMain.handle('recents:remove', (_e, payload) => store.removeRecent(payload && payload.path));
  ipcMain.handle('recents:clear', () => store.clearRecents());

  // ---------- 剪贴板 ----------
  ipcMain.handle('clip:readText', () => clipboard.readText());
  ipcMain.handle('clip:writeText', (_e, payload) => {
    clipboard.writeText(String((payload && payload.text) != null ? payload.text : ''));
    return { ok: true };
  });

  // ---------- 启动参数文件 ----------
  ipcMain.handle('app:launchPaths', () => {
    const arr = Array.isArray(launchPathsRef.value) ? launchPathsRef.value.slice() : [];
    launchPathsRef.value = [];
    return arr;
  });

  // ---------- 外部修改轮询 ----------
  function pollExternal() {
    const now = Date.now();
    for (const rec of registry.values()) {
      try {
        const st = fs.statSync(rec.path);
        const selfUntil = selfWrites.get(rec.path.toLowerCase()) || 0;
        if (now < selfUntil) {
          rec.mtimeMs = st.mtimeMs;
          rec.size = st.size;
          continue;
        }
        if (st.mtimeMs !== rec.mtimeMs || st.size !== rec.size) {
          rec.mtimeMs = st.mtimeMs;
          rec.size = st.size;
          send('evt:externalChange', { docId: rec.docId, path: rec.path, size: st.size, mtimeMs: st.mtimeMs });
        }
      } catch {
        // 文件被移动或删除：不反复提示（v1）
      }
    }
  }

  return {
    registry,
    send,
    closeRecord,
    closeAll,
    pollExternal,
    HUGE_THRESHOLD,
    EDITABLE_LIMIT,
    LINE_STRIDE,
  };
}

module.exports = { registerIpc };