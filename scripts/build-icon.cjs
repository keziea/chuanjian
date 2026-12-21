'use strict';

/**
 * 川笺图标生成脚本（无第三方依赖）
 * 产出：
 *   public/icon.png  256×256 应用窗口/文档图标
 *   build/icon.ico   256×256 Windows 安装包与可执行文件图标（PNG 压缩 ICO）
 *
 * 图案与界面中的 brandMark 一致：圆角笺形底 + 三道流水线 + 朱砂印。
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const SIZE = 256;
const SS = 3; // 超采样倍数
const VB = 48; // 与 brandMark viewBox 一致
const K = SIZE / VB;

const PAPER = [250, 243, 230];
const ACCENT = [180, 85, 47];
const PAPER_EDGE = [205, 170, 128];

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function smooth(e0, e1, x) { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }

/** 圆角矩形 SDF（负值在内） */
function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

/** 点到线段距离 */
function distSeg(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const l2 = vx * vx + vy * vy;
  let t = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

/** 生成一条流水线的折线采样点（viewBox 坐标） */
function wavePoints(y0, xStart, xEnd, amp, period, phase = 0) {
  const pts = [];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const x = xStart + ((xEnd - xStart) * i) / N;
    const y = y0 - amp * Math.sin(((x - xStart) / period) * Math.PI * 2 + phase);
    pts.push([x, y]);
  }
  return pts;
}

function distPolyline(px, py, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dd = distSeg(px, py, a[0], a[1], b[0], b[1]);
    if (dd < d) d = dd;
  }
  return d;
}

const LINES = [
  wavePoints(16.5, 11, 36, 1.65, 24, 0.15),
  wavePoints(24, 11, 36, 1.65, 24, 0.15),
  wavePoints(31.5, 11, 27, 1.65, 24, 0.15),
];

function insideSeal(x, y) {
  return sdRoundRect(x, y, 35.5, 33.5, 5, 5, 2.9) <= 0;
}

function sealLineHit(x, y) {
  const d1 = distSeg(x, y, 33.2, 33.5, 37.8, 33.5);
  const d2 = distSeg(x, y, 35.5, 31.6, 35.5, 35.4);
  return Math.min(d1, d2) <= 0.82;
}

/** 采样单点颜色（返回 [r,g,b,a]，viewBox 坐标） */
function sample(x, y) {
  const sdf = sdRoundRect(x, y, 24, 24, 21, 21, 12.6);
  if (sdf > 0.06) return [0, 0, 0, 0];

  // 底色（外缘一圈淡描边，与界面 brandMark 的 stroke 一致）
  let col = PAPER.slice();
  const edge = smooth(-0.9, -1.9, sdf); // sdf 在 -0.9..-1.9 之间渐变到描边色
  if (sdf < -0.55) {
    // 靠近边缘：sdf 越接近 0 越偏描边
  }
  const edgeMix = clamp((-sdf) < 1.1 ? (1.1 + sdf) / 1.1 : 0, 0, 1) * 0.55;
  col = [
    Math.round(PAPER[0] * (1 - edgeMix) + PAPER_EDGE[0] * edgeMix),
    Math.round(PAPER[1] * (1 - edgeMix) + PAPER_EDGE[1] * edgeMix),
    Math.round(PAPER[2] * (1 - edgeMix) + PAPER_EDGE[2] * edgeMix),
  ];

  // 流水线
  const strokeHalf = 1.42;
  let flowMix = 0;
  for (const pts of LINES) {
    const d = distPolyline(x, y, pts);
    if (d < strokeHalf + 0.25) {
      flowMix = Math.max(flowMix, smooth(strokeHalf + 0.22, strokeHalf - 0.12, d));
    }
  }
  if (flowMix > 0) {
    col = [
      Math.round(col[0] * (1 - flowMix) + ACCENT[0] * flowMix),
      Math.round(col[1] * (1 - flowMix) + ACCENT[1] * flowMix),
      Math.round(col[2] * (1 - flowMix) + ACCENT[2] * flowMix),
    ];
  }

  // 朱砂印
  if (insideSeal(x, y)) {
    const sealD = sdRoundRect(x, y, 35.5, 33.5, 5, 5, 2.9);
    const sealMix = smooth(0.12, -0.12, sealD);
    col = [
      Math.round(col[0] * (1 - sealMix) + ACCENT[0] * sealMix),
      Math.round(col[1] * (1 - sealMix) + ACCENT[1] * sealMix),
      Math.round(col[2] * (1 - sealMix) + ACCENT[2] * sealMix),
    ];
    // 印中十字（透出纸色）
    if (sealLineHit(x, y)) {
      col = PAPER.slice();
    }
  }

  const alphaMix = smooth(0.06, -0.06, sdf);
  return [col[0], col[1], col[2], Math.round(alphaMix * 255)];
}

function render() {
  const raw = Buffer.alloc(SIZE * SIZE * 4);
  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const cx = (px + (sx + 0.5) / SS) / K;
          const cy = (py + (sy + 0.5) / SS) / K;
          const c = sample(cx, cy);
          const af = c[3] / 255;
          r += c[0] * af;
          g += c[1] * af;
          b += c[2] * af;
          a += af;
        }
      }
      const n = SS * SS;
      const alpha = a / n;
      const i = (py * SIZE + px) * 4;
      if (alpha > 0.0001) {
        raw[i] = Math.round(clamp(r / a, 0, 255));
        raw[i + 1] = Math.round(clamp(g / a, 0, 255));
        raw[i + 2] = Math.round(clamp(b / a, 0, 255));
        raw[i + 3] = Math.round(clamp(alpha * 255, 0, 255));
      } else {
        raw[i] = raw[i + 1] = raw[i + 2] = raw[i + 3] = 0;
      }
    }
  }
  return raw;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(zlib.crc32(Buffer.concat([typeBuf, data])) >>> 0, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(rgba, w, h) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const stride = w * 4;
  const lines = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    lines[y * (stride + 1)] = 0; // filter: None
    rgba.copy(lines, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(lines, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function encodeIco(png) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // count
  const entry = Buffer.alloc(16);
  entry[0] = 0; // 0 表示 256
  entry[1] = 0;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(22, 12);
  return Buffer.concat([header, entry, png]);
}

function main() {
  const rgba = render();
  const png = encodePng(rgba, SIZE, SIZE);
  const pubDir = path.join(ROOT, 'public');
  const buildDir = path.join(ROOT, 'build');
  fs.mkdirSync(pubDir, { recursive: true });
  fs.mkdirSync(buildDir, { recursive: true });
  fs.writeFileSync(path.join(pubDir, 'icon.png'), png);
  fs.writeFileSync(path.join(buildDir, 'icon.ico'), encodeIco(png));
  console.log(`[icon] public/icon.png (${png.length} bytes)`);
  console.log(`[icon] build/icon.ico  (${22 + png.length} bytes)`);
}

main();