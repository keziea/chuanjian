'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const enc = require('./encoding.cjs');

const HUGE_THRESHOLD = 48 * 1024 * 1024;       // 48 MiB：超过进入极速模式
const EDITABLE_LIMIT = 128 * 1024 * 1024;      // 极速模式可载入完整编辑的上限
const LINE_STRIDE = 128;                        // 稀疏索引步长（行）
const INDEX_CHUNK = 4 * 1024 * 1024;            // 索引扫描块
const VIEW_CHUNK = 256 * 1024;                  // 视口初始读窗
const VIEW_CHUNK_MAX = 2 * 1024 * 1024;         // 视口最大读窗
const FIRST_WINDOW = 256 * 1024;                // 首屏读窗
const MAX_LINE_CHARS = 16384;                   // 单行显示上限（字符）
const VIEW_CACHE_SIZE = 8;

function alignDown(v, unit) {
  return v - (v % unit);
}

class HugeFileEngine {
  /**
   * @param {string} filePath
   * @param {{encoding:string,bomLength:number,eol:'LF'|'CRLF',size:number,language:string}} meta
   * @param {{onProgress?:Function,onDone?:Function,onSearchProgress?:Function}} hooks
   */
  constructor(filePath, meta, hooks = {}) {
    this.path = filePath;
    this.name = path.basename(filePath);
    this.encoding = meta.encoding;
    this.bomLength = meta.bomLength || 0;
    this.eol = meta.eol || 'LF';
    this.size = meta.size;
    this.language = meta.language || 'plaintext';
    this.unit = enc.getEncoding(this.encoding).unit;
    this.contentStart = alignDown(this.bomLength, this.unit);
    this.hooks = hooks;

    this.fd = fs.openSync(filePath, 'r');
    this.closed = false;
    this.indexWorker = null;
    this.searchWorker = null;
    this.searchJobId = null;

    this.complete = false;
    this.progress = 0;
    this.scannedBytes = 0;
    this.totalLines = 0;
    this.checkpoints = null;
    this.charCount = 0;
    this.longestLineBytes = 0;
    this.indexElapsedMs = 0;
    this.error = null;
    this.indexStartedAt = 0;
    this.viewCache = new Map();
  }

  get canLoadAll() {
    return this.size <= EDITABLE_LIMIT;
  }

  _readWindow(offset, length) {
    const start = Math.max(this.contentStart, alignDown(offset, this.unit));
    let len = Math.min(length, this.size - start);
    len = alignDown(len, this.unit);
    if (len <= 0) return { buffer: Buffer.alloc(0), start, eof: start >= this.size };
    const buf = Buffer.allocUnsafe(len);
    const bytesRead = fs.readSync(this.fd, buf, 0, len, start);
    return { buffer: bytesRead === len ? buf : buf.subarray(0, bytesRead), start, eof: start + bytesRead >= this.size };
  }

  _decode(buffer) {
    const text = enc.decodeBuffer(buffer, this.encoding);
    return enc.normalizeNewlines(text);
  }

  firstLines(count = 80) {
    const { buffer } = this._readWindow(this.contentStart, FIRST_WINDOW);
    const text = this._decode(buffer);
    const parts = text.split('\n');
    // 非 EOF 时最后一段可能是被窗口截断的半行
    if (this.contentStart + buffer.length < this.size && parts.length > 1) parts.pop();
    return parts.slice(0, count).map((l) => (l.length > MAX_LINE_CHARS ? l.slice(0, MAX_LINE_CHARS) : l));
  }

  startIndex() {
    if (this.closed || this.indexWorker) return;
    this.indexStartedAt = Date.now();
    const worker = new Worker(path.join(__dirname, '..', 'workers', 'fileIndexWorker.cjs'), {
      workerData: {
        path: this.path,
        encoding: this.encoding,
        contentStart: this.contentStart,
        size: this.size,
        stride: LINE_STRIDE,
        chunkSize: INDEX_CHUNK,
      },
    });
    this.indexWorker = worker;
    worker.on('message', (msg) => {
      if (this.closed) return;
      if (msg.type === 'progress') {
        this.progress = msg.progress;
        this.scannedBytes = msg.scannedBytes;
        this.estimatedLines = msg.lines;
        if (typeof this.hooks.onProgress === 'function') {
          this.hooks.onProgress({
            docId: this.docId,
            progress: msg.progress,
            lines: msg.lines,
            scannedBytes: msg.scannedBytes,
          });
        }
      } else if (msg.type === 'done') {
        this.complete = true;
        this.progress = 1;
        this.scannedBytes = this.size - this.contentStart;
        this.totalLines = msg.totalLines;
        this.checkpoints = msg.checkpoints instanceof Float64Array ? msg.checkpoints : Float64Array.from(msg.checkpoints || [this.contentStart]);
        this.charCount = msg.charCount;
        this.longestLineBytes = msg.longestLineBytes;
        this.indexElapsedMs = msg.elapsedMs || Date.now() - this.indexStartedAt;
        this.viewCache.clear();
        if (typeof this.hooks.onDone === 'function') {
          this.hooks.onDone({
            docId: this.docId,
            totalLines: this.totalLines,
            charCount: this.charCount,
            longestLineBytes: this.longestLineBytes,
            elapsedMs: this.indexElapsedMs,
            checkpointsCount: this.checkpoints.length,
          });
        }
        this.indexWorker = null;
        worker.terminate().catch(() => {});
      } else if (msg.type === 'error') {
        this.error = msg.message || '索引失败';
        this.indexWorker = null;
        if (typeof this.hooks.onDone === 'function') this.hooks.onDone({ docId: this.docId, error: this.error });
        worker.terminate().catch(() => {});
      }
    });
    worker.on('error', (err) => {
      this.error = err && err.message ? err.message : String(err);
      this.indexWorker = null;
      if (typeof this.hooks.onDone === 'function') this.hooks.onDone({ docId: this.docId, error: this.error });
    });
  }

  _cacheGet(key) {
    if (!this.viewCache.has(key)) return null;
    const val = this.viewCache.get(key);
    this.viewCache.delete(key);
    this.viewCache.set(key, val);
    return val;
  }

  _cacheSet(key, val) {
    this.viewCache.set(key, val);
    while (this.viewCache.size > VIEW_CACHE_SIZE) {
      this.viewCache.delete(this.viewCache.keys().next().value);
    }
  }

  /** 索引完成后的按行读取：检查点 + 最多 128 行扫描，读窗 256KiB 起倍增。 */
  readLinesByIndex(startLine, count) {
    if (this.complete !== true) {
      const err = new Error('行索引尚未完成');
      err.code = 'INDEX_NOT_READY';
      throw err;
    }
    const total = Math.max(1, this.totalLines);
    const start = Math.max(0, Math.min(total - 1, Math.floor(startLine) || 0));
    const n = Math.max(1, Math.min(400, Math.floor(count) || 1));
    const key = start + ':' + n;
    const cached = this._cacheGet(key);
    if (cached) return cached;

    const cpIdx = Math.floor(start / LINE_STRIDE);
    const baseLine = cpIdx * LINE_STRIDE;
    const skip = start - baseLine;
    const offset = this.checkpoints && this.checkpoints[cpIdx] != null ? this.checkpoints[cpIdx] : this.contentStart;

    let windowSize = VIEW_CHUNK;
    let lines = [];
    let truncated = false;
    for (;;) {
      const { buffer, eof } = this._readWindow(offset, windowSize);
      const text = this._decode(buffer);
      const parts = text.split('\n');
      // 非 EOF 时最后一段是被窗口截断的半行
      const completeCount = eof ? parts.length : parts.length - 1;
      if (completeCount >= skip + n || eof || windowSize >= VIEW_CHUNK_MAX) {
        const usable = eof ? parts : parts.slice(0, parts.length - 1);
        lines = usable.slice(skip, skip + n).map((l) => (l.length > MAX_LINE_CHARS ? ((truncated = true), l.slice(0, MAX_LINE_CHARS)) : l));
        break;
      }
      windowSize *= 2;
    }
    const result = { lines, startLine: start, truncated };
    this._cacheSet(key, result);
    return result;
  }

  /** 索引未完成时的按比例浏览：按字节比例取附近完整行。 */
  readAtFraction(fraction, count) {
    const f = Math.max(0, Math.min(1, Number(fraction) || 0));
    const n = Math.max(1, Math.min(200, Math.floor(count) || 1));
    const dataLen = Math.max(0, this.size - this.contentStart);
    let target = this.contentStart + Math.floor(f * dataLen);
    target = Math.max(this.contentStart, alignDown(target, this.unit));
    let winStart = Math.max(this.contentStart, alignDown(target - 64 * 1024, this.unit));
    let windowSize = VIEW_CHUNK;
    let lines = [];
    let rawLines = [];
    let eof = false;
    let truncated = false;
    for (;;) {
      const w = this._readWindow(winStart, windowSize);
      eof = w.eof;
      const text = this._decode(w.buffer);
      const parts = text.split('\n');
      let usable = eof ? parts : parts.slice(0, parts.length - 1);
      // 起点不是文件头时，第一段从半个行开始，丢弃
      if (winStart > this.contentStart) usable = usable.slice(1);
      rawLines = usable;
      if (usable.length >= n || eof || windowSize >= VIEW_CHUNK_MAX) {
        lines = usable.slice(0, n).map((l) => (l.length > MAX_LINE_CHARS ? ((truncated = true), l.slice(0, MAX_LINE_CHARS)) : l));
        break;
      }
      const oldStart = winStart;
      winStart = Math.max(this.contentStart, alignDown(winStart - 256 * 1024, this.unit));
      windowSize += oldStart - winStart;
      if (winStart === oldStart) break;
    }
    return { lines, fraction: f, truncated, atStart: winStart <= this.contentStart, atEnd: eof };
  }

  startSearch(jobId, query, options) {
    this.cancelSearch();
    this.searchJobId = jobId;
    const worker = new Worker(path.join(__dirname, '..', 'workers', 'fileSearchWorker.cjs'), {
      workerData: {
        path: this.path,
        encoding: this.encoding,
        contentStart: this.contentStart,
        size: this.size,
        query: query == null ? '' : String(query),
        options: {
          regex: !!(options && options.regex),
          caseSensitive: !!(options && options.caseSensitive),
          wholeWord: !!(options && options.wholeWord),
        },
        limit: 5000,
        carry: 8192,
      },
    });
    this.searchWorker = worker;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        if (this.searchWorker === worker) {
          this.searchWorker = null;
          this.searchJobId = null;
        }
        worker.terminate().catch(() => {});
        resolve(payload);
      };
      worker.on('message', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'progress') {
          if (this.searchJobId === jobId && typeof this.hooks.onSearchProgress === 'function') {
            this.hooks.onSearchProgress({ docId: this.docId, jobId, scanned: msg.scanned, size: msg.size, found: msg.found });
          }
        } else if (msg.type === 'done') {
          finish(msg);
        }
      });
      worker.on('error', (err) => finish({ ok: false, error: err && err.message ? err.message : String(err), matches: [], totalFound: 0, truncated: false, elapsedMs: 0 }));
      worker.on('exit', (code) => {
        if (!settled) finish({ ok: false, canceled: true, error: code === 0 ? '搜索已取消' : `搜索进程异常退出（${code}）`, matches: [], totalFound: 0, truncated: false, elapsedMs: 0 });
      });
    });
  }

  cancelSearch() {
    if (this.searchWorker) {
      const w = this.searchWorker;
      this.searchWorker = null;
      this.searchJobId = null;
      w.terminate().catch(() => {});
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.cancelSearch();
    if (this.indexWorker) {
      this.indexWorker.terminate().catch(() => {});
      this.indexWorker = null;
    }
    try {
      if (this.fd != null) fs.closeSync(this.fd);
    } catch {
      // 忽略关闭错误
    }
    this.fd = null;
    this.viewCache.clear();
  }
}

module.exports = {
  HugeFileEngine,
  HUGE_THRESHOLD,
  EDITABLE_LIMIT,
  LINE_STRIDE,
};