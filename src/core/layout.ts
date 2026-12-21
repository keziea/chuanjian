import type { Pos } from './types';
import { MAX_WRAP_CHARS, MAX_WRAP_LINES } from './constants';

export interface VisualRow { line: number; start: number; end: number; }

// 字符像素宽度由编辑器注入（canvas measureText，带缓存），从而在宋体/黑体/等宽字体下都保持光标与选区对齐
let pixelProvider: ((cp: number) => number) | null = null;

export function setCharMeasurer(fn: ((cp: number) => number) | null): void {
  pixelProvider = fn;
}

/** 单个 Unicode 码点的近似显示列宽（用于制表位、回退测量与测试）。 */
export function charDisplayWidth(cp: number): number {
  if (cp === 0) return 0;
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if ((cp >= 0x0300 && cp <= 0x036f) || (cp >= 0x1ab0 && cp <= 0x1aff) || (cp >= 0x1dc0 && cp <= 0x1dff) || (cp >= 0x20d0 && cp <= 0x20ff) || (cp >= 0xfe20 && cp <= 0xfe2f)) return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x2329 || cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3040 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xa000 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) return 2;
  return 1;
}

function cpWidth(cp: number, fallbackCell: number): number {
  if (cp === 0) return 0;
  if (pixelProvider) return pixelProvider(cp);
  const cols = charDisplayWidth(cp);
  return cols > 0 ? cols * fallbackCell : 0;
}

function tabPx(col: number, tabSize: number, spaceWidth: number): number {
  return spaceWidth * (tabSize - (col % tabSize));
}

export function displayCols(text: string, start = 0, end = text.length, tabSize = 4): number {
  let col = 0;
  let i = Math.max(0, start);
  const stop = Math.min(text.length, end);
  while (i < stop) {
    const cp = text.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    if (cp === 9) col += tabSize - (col % tabSize);
    else col += charDisplayWidth(cp);
    i += len;
  }
  return col;
}

/** 按像素宽度把逻辑行折成 [start,end) 区间（UTF-16 下标）。制表位按 4 列对齐。 */
export function wrapLine(line: string, maxWidthPx: number, tabSize: number, spaceWidth: number): Array<[number, number]> {
  if (!line.length) return [[0, 0]];
  const out: Array<[number, number]> = [];
  let start = 0;
  let x = 0;
  let col = 0;
  let i = 0;
  const limit = Math.max(spaceWidth * 4, maxWidthPx);
  while (i < line.length) {
    const cp = line.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    let w: number;
    if (cp === 9) w = tabPx(col, tabSize, spaceWidth);
    else w = cpWidth(cp, spaceWidth);
    if (x > 0.01 && x + w > limit + 0.01) {
      out.push([start, i]);
      start = i;
      x = 0;
      col = 0;
      if (cp === 9) w = tabPx(0, tabSize, spaceWidth);
    }
    x += w;
    col += cp === 9 ? Math.max(1, Math.round(w / Math.max(1, spaceWidth))) : Math.max(1, charDisplayWidth(cp) || 1);
    i += len;
  }
  out.push([start, line.length]);
  return out;
}

export function wrapAllowed(lineCount: number, totalChars: number): boolean {
  return lineCount <= MAX_WRAP_LINES && totalChars <= MAX_WRAP_CHARS;
}

function spliceLarge<T>(arr: T[], start: number, deleteCount: number, items: T[]): void {
  const CHUNK = 4000;
  if (items.length <= CHUNK) {
    arr.splice(start, deleteCount, ...items);
    return;
  }
  arr.splice(start, deleteCount);
  for (let i = 0; i < items.length; i += CHUNK) {
    arr.splice(start + i, 0, ...items.slice(i, i + CHUNK));
  }
}

export class VirtualLayout {
  wrap = false;
  rows: VisualRow[] | null = null;
  lineRowStart: number[] | null = null;
  lineCount = 0;
  totalRows = 0;
  maxRowWidth = 800;      // 可用像素宽度
  spaceWidth = 8;         // 一个空格的像素宽度
  colsPerRow = 80;        // 约等于 maxRowWidth / spaceWidth，仅作调试/兼容
  tabSize = 4;
  maxLineLength = 0;

  rebuild(lines: string[], maxRowWidth: number, wrap: boolean, tabSize: number, spaceWidth = 8): void {
    this.lineCount = lines.length;
    this.tabSize = tabSize;
    this.spaceWidth = Math.max(1, spaceWidth);
    this.maxRowWidth = Math.max(this.spaceWidth * 4, maxRowWidth);
    this.colsPerRow = Math.max(4, Math.floor(this.maxRowWidth / this.spaceWidth));
    if (!wrap) {
      this.wrap = false;
      this.rows = null;
      this.lineRowStart = null;
      this.totalRows = lines.length;
      this.maxLineLength = 0;
      return;
    }
    this.wrap = true;
    const rows: VisualRow[] = [];
    const lineRowStart: number[] = new Array(lines.length + 1);
    lineRowStart[0] = 0;
    let maxLen = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.length > maxLen) maxLen = line.length;
      if (line.length === 0) {
        rows.push({ line: i, start: 0, end: 0 });
      } else {
        const segs = wrapLine(line, this.maxRowWidth, this.tabSize, this.spaceWidth);
        for (let s = 0; s < segs.length; s++) rows.push({ line: i, start: segs[s][0], end: segs[s][1] });
      }
      lineRowStart[i + 1] = rows.length;
    }
    this.rows = rows;
    this.lineRowStart = lineRowStart;
    this.totalRows = rows.length;
    this.maxLineLength = maxLen;
  }

  /** 局部更新：仅重排被编辑的逻辑行，并平移后续行的视觉行前缀。 */
  applyEdit(startLine: number, oldLineCount: number, insertedLines: string[]): void {
    if (!this.wrap || !this.lineRowStart || !this.rows) {
      this.lineCount = Math.max(0, this.lineCount - oldLineCount + insertedLines.length);
      this.totalRows = this.lineCount;
      return;
    }
    const rows = this.rows;
    const lineRowStart = this.lineRowStart;
    const oldStartRow = lineRowStart[startLine];
    const oldEndRow = lineRowStart[startLine + oldLineCount];
    const newRows: VisualRow[] = [];
    const starts: number[] = [oldStartRow];
    let r = oldStartRow;
    let maxLen = this.maxLineLength;
    for (let i = 0; i < insertedLines.length; i++) {
      const line = insertedLines[i];
      const lineNo = startLine + i;
      if (line.length > maxLen) maxLen = line.length;
      if (line.length === 0) {
        newRows.push({ line: lineNo, start: 0, end: 0 });
        r += 1;
      } else {
        const segs = wrapLine(line, this.maxRowWidth, this.tabSize, this.spaceWidth);
        for (let s = 0; s < segs.length; s++) {
          newRows.push({ line: lineNo, start: segs[s][0], end: segs[s][1] });
          r++;
        }
      }
      starts.push(r);
    }
    spliceLarge(rows, oldStartRow, oldEndRow - oldStartRow, newRows);
    const lineDelta = insertedLines.length - oldLineCount;
    if (lineDelta !== 0) {
      for (let i = oldStartRow + newRows.length; i < rows.length; i++) rows[i].line += lineDelta;
    }
    spliceLarge(lineRowStart, startLine, oldLineCount + 1, starts);
    const delta = r - oldEndRow;
    const shiftFrom = startLine + starts.length;
    if (delta !== 0) {
      for (let i = shiftFrom; i < lineRowStart.length; i++) lineRowStart[i] += delta;
    }
    this.lineCount = Math.max(0, this.lineCount - oldLineCount + insertedLines.length);
    this.totalRows = rows.length;
    this.maxLineLength = maxLen;
  }

  rowOf(pos: Pos): number {
    const line = Math.max(0, Math.min(Math.max(0, this.lineCount - 1), pos.line));
    if (!this.wrap || !this.lineRowStart || !this.rows) return line;
    const s = this.lineRowStart[line];
    const e = this.lineRowStart[line + 1];
    if (e <= s) return Math.max(0, Math.min(this.totalRows - 1, s));
    const col = Math.max(0, pos.col);
    for (let r = s; r < e; r++) {
      const row = this.rows[r];
      if (col < row.end || r === e - 1) return r;
    }
    return e - 1;
  }

  rowInfo(row: number, lines: string[]): VisualRow {
    if (this.wrap && this.rows) {
      const r = Math.max(0, Math.min(this.rows.length - 1, row));
      return this.rows[r];
    }
    const line = Math.max(0, Math.min(lines.length - 1, row));
    return { line, start: 0, end: (lines[line] || '').length };
  }

  posAt(row: number, colInRow: number, lines: string[]): Pos {
    const info = this.rowInfo(row, lines);
    if (!this.wrap) {
      const lineText = lines[info.line] || '';
      return { line: info.line, col: Math.max(0, Math.min(lineText.length, colInRow)) };
    }
    const col = Math.max(info.start, Math.min(info.end, info.start + Math.max(0, colInRow)));
    return { line: info.line, col };
  }

  /** 像素 x（相对正文左边缘）→ 逻辑列，按字符中点取整。 */
  posFromX(row: number, x: number, lines: string[]): Pos {
    const info = this.rowInfo(row, lines);
    const line = lines[info.line] || '';
    const start = this.wrap ? info.start : 0;
    const end = this.wrap ? info.end : line.length;
    if (x <= 0) return { line: info.line, col: start };
    let relX = 0;
    let colCount = 0;
    let i = start;
    while (i < end) {
      const cp = line.codePointAt(i)!;
      const len = cp > 0xffff ? 2 : 1;
      const w = cp === 9 ? tabPx(colCount, this.tabSize, this.spaceWidth) : cpWidth(cp, this.spaceWidth);
      if (x < relX + w / 2) return { line: info.line, col: i };
      relX += w;
      colCount += cp === 9 ? Math.max(1, Math.round(w / Math.max(1, this.spaceWidth))) : Math.max(1, charDisplayWidth(cp) || 1);
      i += len;
    }
    return { line: info.line, col: end };
  }

  /** 光标在该视觉行内的像素 x（相对正文左边缘）。 */
  xOfPos(pos: Pos, lines: string[]): number {
    const row = this.rowOf(pos);
    const info = this.rowInfo(row, lines);
    const line = lines[info.line] || '';
    const start = this.wrap ? info.start : 0;
    const end = this.wrap ? info.end : line.length;
    const col = Math.max(start, Math.min(end, pos.col));
    let x = 0;
    let colCount = 0;
    let i = start;
    while (i < col) {
      const cp = line.codePointAt(i)!;
      const len = cp > 0xffff ? 2 : 1;
      const w = cp === 9 ? tabPx(colCount, this.tabSize, this.spaceWidth) : cpWidth(cp, this.spaceWidth);
      x += w;
      colCount += cp === 9 ? Math.max(1, Math.round(w / Math.max(1, this.spaceWidth))) : Math.max(1, charDisplayWidth(cp) || 1);
      i += Math.min(len, col - i);
    }
    return x;
  }

  /** 从某个逻辑列到可见行末尾的像素宽度（用于计算选区矩形）。 */
  widthBetween(line: string, startCol: number, endCol: number): number {
    let x = 0;
    let colCount = 0;
    let i = Math.max(0, Math.min(line.length, startCol));
    const stop = Math.max(i, Math.min(line.length, endCol));
    while (i < stop) {
      const cp = line.codePointAt(i)!;
      const len = cp > 0xffff ? 2 : 1;
      const w = cp === 9 ? tabPx(colCount, this.tabSize, this.spaceWidth) : cpWidth(cp, this.spaceWidth);
      x += w;
      colCount += cp === 9 ? Math.max(1, Math.round(w / Math.max(1, this.spaceWidth))) : Math.max(1, charDisplayWidth(cp) || 1);
      i += Math.min(len, stop - i);
    }
    return x;
  }
}