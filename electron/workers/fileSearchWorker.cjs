'use strict';

// 大文件流式搜索 Worker：4 MiB 块读取 → 流式解码 → 正则/文本匹配。
// 结果包含精确的行号/列号（通过跳过块时累计换行数），不把整文件载入内存。
const { workerData, parentPort } = require('worker_threads');
const fs = require('node:fs');
const iconv = require('iconv-lite');

const { path, encoding, contentStart, size, query, options, limit, carry } = workerData;
const startedAt = Date.now();
const CHUNK = 4 * 1024 * 1024;
const WORD_LEFT = '(?<![A-Za-z0-9_\\u4e00-\\u9fff])';
const WORD_RIGHT = '(?![A-Za-z0-9_\\u4e00-\\u9fff])';

function post(msg) {
  parentPort.postMessage(msg);
}

function buildRegex() {
  const q = String(query == null ? '' : query);
  if (q.length === 0) return { regex: null, error: '查找内容不能为空' };
  const ci = !options.caseSensitive;
  let source;
  let flags = 'g' + (ci ? 'i' : '');
  if (options.regex) {
    source = q;
  } else {
    source = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  if (options.wholeWord) source = WORD_LEFT + '(?:' + source + ')' + WORD_RIGHT;
  try {
    return { regex: new RegExp(source, flags), error: null };
  } catch (err) {
    return { regex: null, error: '正则表达式无效：' + (err && err.message ? err.message : String(err)) };
  }
}

function makeDecoder() {
  if (encoding === 'gb18030' || encoding === 'big5' || encoding === 'shift_jis' || encoding === 'windows-1252') {
    return iconv.getDecoder(encoding === 'gb18030' ? 'gb18030' : encoding);
  }
  return new TextDecoder(encoding === 'utf16be' ? 'utf-16be' : encoding === 'utf16le' ? 'utf-16le' : 'utf-8', {
    fatal: false,
  });
}

function run() {
  const built = buildRegex();
  if (built.error) {
    post({ type: 'done', ok: false, error: built.error, matches: [], totalFound: 0, truncated: false, scannedBytes: 0, elapsedMs: Date.now() - startedAt });
    return;
  }
  const re = built.regex;
  const fd = fs.openSync(path, 'r');
  const dec = makeDecoder();
  const unit = encoding === 'utf16le' || encoding === 'utf16be' ? 2 : 1;
  const streamDecode = typeof dec.decode === 'function' && !(dec.constructor && dec.constructor.name === 'Decoder');
  // iconv 的 decoder 使用 write/end；TextDecoder 使用 decode(chunk,{stream})
  const isIconv = !streamDecode;

  function decodeChunk(buf) {
    if (isIconv) {
      const s1 = dec.write(buf);
      return typeof s1 === 'string' ? s1 : s1.toString('utf8');
    }
    return dec.decode(buf, { stream: true });
  }
  function flushDecoder() {
    if (isIconv) {
      const s1 = dec.end();
      return typeof s1 === 'string' ? s1 : s1.toString('utf8');
    }
    return dec.decode();
  }

  let position = contentStart - (contentStart % unit);
  const totalDataBytes = Math.max(1, size - contentStart);
  let buffer = '';
  let baseAbs = 0;          // buffer[0] 对应的全文绝对字符偏移
  let curLine = 0;          // 当前扫描到的绝对行号（0 起始）
  let curLineStartAbs = 0;  // 当前行在全文中的起始字符偏移
  let localScan = 0;        // buffer 内已累计换行的位置
  let totalFound = 0;
  const matches = [];
  let truncated = false;
  let eof = position >= size;
  let scanned = 0;
  let lastProgressAt = 0;

  function stripTrailingCR(s) {
    return s.endsWith('\r') ? s.slice(0, -1) : s;
  }

  while (!eof) {
    const toRead = Math.min(CHUNK, size - position);
    const buf = Buffer.allocUnsafe(toRead);
    const bytesRead = fs.readSync(fd, buf, 0, toRead, position);
    if (bytesRead <= 0) {
      eof = true;
      break;
    }
    position += bytesRead;
    scanned += bytesRead;
    eof = position >= size;
    buffer += decodeChunk(bytesRead === toRead ? buf : buf.subarray(0, bytesRead));
    if (eof) buffer += flushDecoder();

    const processLimit = eof ? buffer.length : Math.max(0, buffer.length - carry);
    if (processLimit <= 0 && !eof) {
      continue;
    }

    // 在 buffer 上执行匹配；仅接受 index < processLimit 的结果
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(buffer)) !== null) {
      if (m.index >= processLimit) break;
      const matchText = m[0];
      const matchAbsStart = baseAbs + m.index;
      // 推进行状态到匹配起点
      for (let k = localScan; k < m.index; k++) {
        if (buffer.charCodeAt(k) === 10) {
          curLine++;
          curLineStartAbs = baseAbs + k + 1;
        }
      }
      localScan = m.index;
      const startLine = curLine;
      const startCol = matchAbsStart - curLineStartAbs;
      const nlCount = matchText.match(/\n/g);
      let endLine = startLine;
      let endCol = startCol + matchText.length;
      if (nlCount) {
        endLine = startLine + nlCount.length;
        const lastSeg = matchText.slice(matchText.lastIndexOf('\n') + 1);
        endCol = stripTrailingCR(lastSeg).length;
      }
      totalFound++;
      if (matches.length < limit) {
        const prev = buffer.slice(Math.max(0, m.index - 48), m.index).replace(/\r?\n/g, ' ⏎ ');
        const next = buffer.slice(m.index + matchText.length, m.index + matchText.length + 72).replace(/\r?\n/g, ' ⏎ ');
        matches.push({
          startLine,
          startCol,
          endLine,
          endCol,
          preview: (prev + matchText.replace(/\r?\n/g, ' ⏎ ') + next).replace(/\r/g, ''),
          start: matchAbsStart,
          end: matchAbsStart + matchText.length,
        });
      } else {
        truncated = true;
      }
      if (matchText.length === 0) re.lastIndex = m.index + 1;
    }

    // 丢弃已处理前缀，同时推进行号状态
    if (eof) {
      localScan = buffer.length;
    } else {
      for (let k = localScan; k < processLimit; k++) {
        if (buffer.charCodeAt(k) === 10) {
          curLine++;
          curLineStartAbs = baseAbs + k + 1;
        }
      }
      buffer = buffer.slice(processLimit);
      baseAbs += processLimit;
      localScan = 0;
    }

    const now = Date.now();
    if (now - lastProgressAt >= 100 || eof) {
      lastProgressAt = now;
      post({ type: 'progress', scanned, size: totalDataBytes, found: totalFound });
    }
  }

  fs.closeSync(fd);
  post({
    type: 'done',
    ok: true,
    matches,
    totalFound,
    truncated,
    scannedBytes: scanned,
    elapsedMs: Date.now() - startedAt,
  });
}

try {
  run();
} catch (err) {
  post({ type: 'done', ok: false, error: err && err.message ? err.message : String(err), matches: [], totalFound: 0, truncated: false, scannedBytes: 0, elapsedMs: Date.now() - startedAt });
}