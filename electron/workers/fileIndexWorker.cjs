'use strict';

// 稀疏行索引 Worker：流式扫描文件，每 stride 行记录一个换行后的字节偏移。
// 绝不把整文件读入内存；单块 4 MiB。
const { workerData, parentPort } = require('worker_threads');
const fs = require('node:fs');

const { path, encoding, contentStart, size, stride, chunkSize } = workerData;
const startedAt = Date.now();

function post(msg, transfer) {
  if (transfer) parentPort.postMessage(msg, transfer);
  else parentPort.postMessage(msg);
}

function alignDown(v, unit) {
  return v - (v % unit);
}

function run() {
  const unit = encoding === 'utf16le' || encoding === 'utf16be' ? 2 : 1;
  const fd = fs.openSync(path, 'r');
  const checkpoints = [contentStart]; // 检查点 k 对应行 k*stride
  let lineCount = 1;                 // 当前累计行数（含首行）
  let lineStartByte = contentStart;
  let longestLineBytes = 0;
  let charCount = 0;
  let scanned = 0;
  let lastPostAt = Date.now();
  let nextPostAt = 64 * 1024 * 1024;

  let position = alignDown(contentStart, unit);
  const totalDataBytes = Math.max(0, size - contentStart);
  if (totalDataBytes === 0) {
    post({ type: 'done', totalLines: 1, checkpoints, charCount: 0, longestLineBytes: 0, elapsedMs: Date.now() - startedAt });
    fs.closeSync(fd);
    return;
  }

  // UTF-16 的 BOM 后内容起点为偶数；contentStart 为 2 或 0，均偶数
  while (position < size) {
    let toRead = Math.min(chunkSize, size - position);
    if (unit === 2) toRead = alignDown(toRead, 2);
    if (toRead <= 0) break;
    const buf = Buffer.allocUnsafe(toRead);
    const bytesRead = fs.readSync(fd, buf, 0, toRead, position);
    if (bytesRead <= 0) break;

    if (unit === 1) {
      if (encoding === 'utf8' || encoding === 'utf8-bom') {
        for (let i = 0; i < bytesRead; i++) {
          const b = buf[i];
          if (b === 0x0a) {
            const abs = position + i;
            const len = abs - lineStartByte;
            if (len > longestLineBytes) longestLineBytes = len;
            lineCount++;
            lineStartByte = abs + 1;
            if ((lineCount - 1) % stride === 0) checkpoints.push(abs + 1);
          } else if ((b & 0xc0) !== 0x80) {
            charCount++;
          }
        }
      } else {
        let idx = buf.indexOf(0x0a, 0);
        // 单字节编码：总数 = 全部字节 - 换行数（GB18030 多字节会被略高估，UI 以“约”标注）
        let newlines = 0;
        while (idx >= 0) {
          newlines++;
          const abs = position + idx;
          const len = abs - lineStartByte;
          if (len > longestLineBytes) longestLineBytes = len;
          lineCount++;
          lineStartByte = abs + 1;
          if ((lineCount - 1) % stride === 0) checkpoints.push(abs + 1);
          idx = buf.indexOf(0x0a, idx + 1);
        }
        charCount += bytesRead - newlines;
      }
    } else {
      const le = encoding === 'utf16le';
      const evenRead = bytesRead - (bytesRead % 2);
      let newlines = 0;
      for (let i = 0; i + 1 < evenRead; i += 2) {
        const isNl = le ? buf[i] === 0x0a && buf[i + 1] === 0x00 : buf[i] === 0x00 && buf[i + 1] === 0x0a;
        if (isNl) {
          newlines++;
          const abs = position + i;
          const len = abs - lineStartByte;
          if (len > longestLineBytes) longestLineBytes = len;
          lineCount++;
          lineStartByte = abs + 2;
          if ((lineCount - 1) % stride === 0) checkpoints.push(abs + 2);
        }
      }
      charCount += evenRead / 2 - newlines;
    }

    position += bytesRead;
    scanned += bytesRead;

    const now = Date.now();
    if (now - lastPostAt >= 80 || scanned >= nextPostAt) {
      lastPostAt = now;
      if (scanned >= nextPostAt) nextPostAt += 64 * 1024 * 1024;
      post({
        type: 'progress',
        progress: Math.min(1, scanned / Math.max(1, totalDataBytes)),
        lines: lineCount,
        scannedBytes: scanned,
      });
    }
  }

  // 最后一行（无结尾换行）的长度
  const lastLen = Math.max(0, size - lineStartByte);
  if (lastLen > longestLineBytes) longestLineBytes = lastLen;

  const cpArr = Float64Array.from(checkpoints);
  post(
    {
      type: 'done',
      totalLines: lineCount,
      checkpoints: cpArr,
      charCount,
      longestLineBytes,
      elapsedMs: Date.now() - startedAt,
    },
    [cpArr.buffer]
  );
  fs.closeSync(fd);
}

try {
  run();
} catch (err) {
  post({ type: 'error', message: err && err.message ? err.message : String(err) });
}