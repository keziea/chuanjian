import type { Pos } from './types';
import { MAX_UNDO } from './constants';

export interface EditSpec {
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
  replacement: string;
}

export interface UndoEdit {
  kind: 'edit';
  startLine: number;
  before: string[];
  after: string[];
  beforeCursor: Pos;
  afterCursor: Pos;
}

export interface UndoGroup {
  kind: 'group';
  entries: UndoEdit[];
  beforeCursor: Pos;
  afterCursor: Pos;
}

export type UndoEntry = UndoEdit | UndoGroup;

export interface ModelChange {
  kind: 'edit' | 'full';
  startLine: number;
  oldLineCount: number;
  newLines: string[];
}

export interface EditResult {
  endLine: number;
  endCol: number;
  lineDelta: number;
}

function normalizeText(text: string): string {
  return String(text == null ? '' : text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * 行文本模型：全文 = lines.join('\n')。所有修改经过 applyEdit / applyEditsGrouped，
 * 撤销条目只保存受影响的行片段，不做整篇快照。
 */
export class TextModel {
  lines: string[];
  version = 0;
  totalChars = 0;
  lastChange: ModelChange = { kind: 'full', startLine: 0, oldLineCount: 0, newLines: [] };
  undoStack: UndoEntry[] = [];
  redoStack: UndoEntry[] = [];

  constructor(text = '') {
    this.lines = normalizeText(text).split('\n');
    this._recountChars();
  }

  get lineCount(): number {
    return this.lines.length;
  }

  get length(): number {
    return this.totalChars + Math.max(0, this.lines.length - 1);
  }

  _recountChars(): void {
    let n = 0;
    for (let i = 0; i < this.lines.length; i++) n += this.lines[i].length;
    this.totalChars = n;
  }

  getText(): string {
    return this.lines.join('\n');
  }

  lineAt(i: number): string {
    return this.lines[i] ?? '';
  }

  clampPos(p: Pos): Pos {
    const line = Math.max(0, Math.min(this.lines.length - 1, Math.floor(p.line) || 0));
    const col = Math.max(0, Math.min(this.lines[line].length, Math.floor(p.col) || 0));
    return { line, col };
  }

  private _pushUndo(entry: UndoEntry): void {
    this.undoStack.push(entry);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
  }

  private _applyInternal(
    startLine: number,
    startCol: number,
    endLine: number,
    endCol: number,
    replacement: string,
    beforeCursor: Pos,
    afterCursorIn?: Pos
  ): { entry: UndoEdit; result: EditResult } {
    const lines = this.lines;
    let sl = Math.max(0, Math.min(lines.length - 1, startLine));
    let el = Math.max(sl, Math.min(lines.length - 1, endLine));
    let sc = Math.max(0, Math.min(lines[sl].length, startCol));
    let ec = Math.max(0, Math.min(lines[el].length, endCol));
    if (sl === el && ec < sc) { const t = sc; sc = ec; ec = t; }
    if (el < sl) { const tl = sl; sl = el; el = tl; }

    const rep = normalizeText(replacement);
    const before = lines.slice(sl, el + 1);
    const head = lines[sl].slice(0, sc);
    const tail = lines[el].slice(ec);
    const joined = head + rep + tail;
    const newLines = joined.split('\n');
    const oldCount = el - sl + 1;
    spliceLines(lines, sl, oldCount, newLines);

    const repLines = (head + rep).split('\n');
    const outEndLine = sl + repLines.length - 1;
    const outEndCol = repLines[repLines.length - 1].length;

    let beforeChars = 0;
    for (const l of before) beforeChars += l.length;
    let afterChars = 0;
    for (const l of newLines) afterChars += l.length;
    this.totalChars += afterChars - beforeChars;

    const afterCursor = afterCursorIn || { line: outEndLine, col: outEndCol };
    const entry: UndoEdit = {
      kind: 'edit',
      startLine: sl,
      before,
      after: newLines,
      beforeCursor: { ...beforeCursor },
      afterCursor: { ...afterCursor },
    };
    this.lastChange = { kind: 'edit', startLine: sl, oldLineCount: oldCount, newLines };
    return { entry, result: { endLine: outEndLine, endCol: outEndCol, lineDelta: newLines.length - oldCount } };
  }

  /** 单次替换编辑。返回插入文本末尾的位置。 */
  applyEdit(
    startLine: number,
    startCol: number,
    endLine: number,
    endCol: number,
    replacement: string,
    beforeCursor?: Pos,
    afterCursor?: Pos
  ): EditResult {
    const bc = beforeCursor || { line: startLine, col: startCol };
    const { entry, result } = this._applyInternal(startLine, startCol, endLine, endCol, replacement, bc, afterCursor);
    this._pushUndo(entry);
    this.redoStack.length = 0;
    this.version++;
    return result;
  }

  /**
   * 批量替换为一个撤销组。edits 的坐标都相对于调用前的文档，且互不重叠。
   * 内部从后往前应用，保证前面的坐标不受影响。
   */
  applyEditsGrouped(edits: EditSpec[], beforeCursor?: Pos, afterCursor?: Pos): void {
    if (!edits || !edits.length) return;
    const sorted = edits.slice().sort((a, b) => (b.startLine - a.startLine) || (b.startCol - a.startCol));
    const entries: UndoEdit[] = [];
    for (const e of sorted) {
      const dummy = { line: e.startLine, col: e.startCol };
      const { entry } = this._applyInternal(e.startLine, e.startCol, e.endLine, e.endCol, e.replacement, dummy, dummy);
      entries.push(entry);
    }
    const bc = beforeCursor || { line: 0, col: 0 };
    const group: UndoGroup = {
      kind: 'group',
      entries,
      beforeCursor: { ...bc },
      afterCursor: afterCursor ? { ...afterCursor } : { ...bc },
    };
    this._pushUndo(group);
    this.redoStack.length = 0;
    this.lastChange = { kind: 'full', startLine: 0, oldLineCount: 0, newLines: [] };
    this.version++;
  }

  undo(): { pos: Pos; changed: boolean } | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    if (entry.kind === 'edit') {
      spliceLines(this.lines, entry.startLine, entry.after.length, entry.before);
      this.redoStack.push(entry);
      this._afterHistory();
      return { pos: { ...entry.beforeCursor }, changed: true };
    }
    for (let i = entry.entries.length - 1; i >= 0; i--) {
      const e = entry.entries[i];
      spliceLines(this.lines, e.startLine, e.after.length, e.before);
    }
    this.redoStack.push(entry);
    this._afterHistory();
    return { pos: { ...entry.beforeCursor }, changed: true };
  }

  redo(): { pos: Pos; changed: boolean } | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    if (entry.kind === 'edit') {
      spliceLines(this.lines, entry.startLine, entry.before.length, entry.after);
      this.undoStack.push(entry);
      this._afterHistory();
      return { pos: { ...entry.afterCursor }, changed: true };
    }
    for (const e of entry.entries) {
      spliceLines(this.lines, e.startLine, e.before.length, e.after);
    }
    this.undoStack.push(entry);
    this._afterHistory();
    return { pos: { ...entry.afterCursor }, changed: true };
  }

  private _afterHistory(): void {
    this._recountChars();
    this.lastChange = { kind: 'full', startLine: 0, oldLineCount: 0, newLines: [] };
    this.version++;
  }

  canUndo(): boolean { return this.undoStack.length > 0; }
  canRedo(): boolean { return this.redoStack.length > 0; }

  /** 由字符偏移换算行列（用于搜索结果/选区的文本工具）。 */
  posAtOffset(offset: number): Pos {
    let off = Math.max(0, Math.min(this.length, Math.floor(offset) || 0));
    for (let i = 0; i < this.lines.length; i++) {
      const len = this.lines[i].length;
      if (off <= len) return { line: i, col: off };
      off -= len + 1;
    }
    const last = this.lines.length - 1;
    return { line: last, col: this.lines[last].length };
  }
}

function spliceLines(arr: string[], start: number, deleteCount: number, items: string[]): void {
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