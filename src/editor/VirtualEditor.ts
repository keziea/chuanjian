import type { EditorSettings, Pos, SearchMatch, SelRange } from '../core/types';
import { TextModel } from '../core/textModel';
import { VirtualLayout, setCharMeasurer, wrapAllowed } from '../core/layout';
import { highlightSegment } from '../core/highlighter';
import { FONT_STACKS } from '../core/settings';
import { getLang } from '../core/languages';

export interface EditorInitialState {
  cursor?: Pos;
  anchor?: Pos | null;
  scrollRow?: number;
}

export interface EditorOptions {
  model: TextModel;
  container: HTMLElement;
  settings: EditorSettings;
  language: string;
  initialState?: EditorInitialState;
}

interface SearchPiece { from: number; to: number; idx: number; }

const OVERSCAN = 10;
const PAD_LEFT = 18;
const PAD_RIGHT = 26;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function isHighSurrogate(code: number): boolean { return code >= 0xd800 && code <= 0xdbff; }
function isLowSurrogate(code: number): boolean { return code >= 0xdc00 && code <= 0xdfff; }

function isWordCode(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || (code >= 0xc0 && code <= 0x24f);
}
function isCjkCode(code: number): boolean {
  return (code >= 0x3400 && code <= 0x4dbf) || (code >= 0x4e00 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0x3040 && code <= 0x30ff) || (code >= 0xac00 && code <= 0xd7a3);
}

export class VirtualEditor {
  readonly kind = 'full' as const;
  model: TextModel;
  language: string;
  cursor: Pos = { line: 0, col: 0 };
  anchor: Pos | null = null;

  onChange?: (source: 'edit' | 'undo' | 'redo' | 'bulk') => void;
  onCursor?: () => void;
  onScroll?: () => void;
  onFocusChange?: (focused: boolean) => void;
  onCopy?: (text: string, isLine: boolean) => void;

  private container: HTMLElement;
  private shell!: HTMLDivElement;
  private gutterEl!: HTMLDivElement;
  private gutterInner!: HTMLDivElement;
  private rowsViewport!: HTMLDivElement;
  private rowsEl!: HTMLDivElement;
  private overlayEl!: HTMLDivElement;
  private scrollerEl!: HTMLDivElement;
  private spacerEl!: HTMLDivElement;
  private imeEl!: HTMLTextAreaElement;

  private opt: EditorSettings;
  private layout = new VirtualLayout();
  private wrapDesired = false;
  private effectiveWrap = false;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cpCache = new Map<number, number>();
  private spaceW = 8;
  private letterPx = 0;
  private fontSize = 17;
  private lineH = 32;
  private caretH = 22;
  private viewportW = 800;
  private viewportH = 500;
  private textW = 760;
  private gutterW = 64;
  private maxScrollX = 0;
  private windowMaxScrollX = 0;

  private scrollTop = 0;
  private scrollLeft = 0;
  private windowStart = -1;
  private windowEnd = -1;
  private windowDirty = true;
  private dimLineForRows = -2;

  private focused = false;
  private composing = false;
  private destroyed = false;
  private typing = false;
  private typingTimer: number | null = null;
  private rafId = 0;
  private resizeObs: ResizeObserver | null = null;

  private goalCol: number | null = null;
  private dragging = false;
  private dragPointerId = -1;

  private searchMatches: SearchMatch[] = [];
  private searchCurrent = -1;
  private searchLineMap = new Map<number, SearchPiece[]>();

  constructor(opts: EditorOptions) {
    this.model = opts.model;
    this.language = opts.language;
    this.opt = { ...opts.settings };
    this.container = opts.container;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;

    this._buildDom();
    this._applySettingsToDom();
    this._refreshMetrics();
    if (opts.initialState) {
      if (opts.initialState.cursor) this.cursor = this.model.clampPos(opts.initialState.cursor);
      if (opts.initialState.anchor) this.anchor = { ...opts.initialState.anchor };
    }
    this.wrapDesired = this._computeInitialWrap();
    // 首次布局：等容器进入 DOM 后由 App 调用 resize；若已有尺寸则直接算
    this.resize();
    if (opts.initialState && opts.initialState.scrollRow) {
      this.scrollerEl.scrollTop = Math.max(0, opts.initialState.scrollRow) * this.lineH;
      this.scrollTop = this.scrollerEl.scrollTop;
    }
    this.ensureCursorVisible(false);
    this.paint();
  }

  private _computeInitialWrap(): boolean {
    const saved = (this.model as any).__cjWrap;
    if (typeof saved === 'boolean') return saved;
    return this.opt.tabSize > 0 && getLang(this.language).wrapByDefault;
  }

  setWrapPreference(wrap: boolean): void {
    const changed = this.wrapDesired !== wrap;
    this.wrapDesired = wrap;
    (this.model as any).__cjWrap = wrap;
    if (changed && this.shell) {
      const row = this.layout.rowOf(this.cursor);
      this.rebuildLayout();
      this.scrollToRow(row, false);
      this.ensureCursorVisible(false);
      this.schedulePaint(true);
    }
  }

  getWrapPreference(): boolean {
    return this.wrapDesired;
  }

  private _buildDom(): void {
    const c = this.container;
    c.innerHTML = '';
    const shell = document.createElement('div');
    shell.className = 'ed-shell';
    shell.tabIndex = -1;
    shell.innerHTML = `
      <div class="ed-gutter"><div class="ed-gutter-inner"></div></div>
      <div class="ed-rows-viewport"><div class="ed-rows"></div></div>
      <div class="ed-overlay"></div>
      <div class="ed-scroller"><div class="ed-spacer"></div></div>
      <textarea class="ed-ime" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="文本编辑区"></textarea>
    `;
    c.appendChild(shell);
    this.shell = shell;
    this.gutterEl = shell.querySelector('.ed-gutter') as HTMLDivElement;
    this.gutterInner = shell.querySelector('.ed-gutter-inner') as HTMLDivElement;
    this.rowsViewport = shell.querySelector('.ed-rows-viewport') as HTMLDivElement;
    this.rowsEl = shell.querySelector('.ed-rows') as HTMLDivElement;
    this.overlayEl = shell.querySelector('.ed-overlay') as HTMLDivElement;
    this.scrollerEl = shell.querySelector('.ed-scroller') as HTMLDivElement;
    this.spacerEl = shell.querySelector('.ed-spacer') as HTMLDivElement;
    this.imeEl = shell.querySelector('.ed-ime') as HTMLTextAreaElement;

    this.imeEl.addEventListener('keydown', (e) => this._onKeyDown(e));
    this.imeEl.addEventListener('input', () => this._onInput());
    this.imeEl.addEventListener('compositionstart', () => {
      this.composing = true;
      this.imeEl.value = '';
      this.imeEl.classList.add('composing');
    });
    this.imeEl.addEventListener('compositionend', (e) => {
      this.composing = false;
      this.imeEl.classList.remove('composing');
      const data = (e as CompositionEvent).data || this.imeEl.value || '';
      this.imeEl.value = '';
      if (data) this.insertText(data);
    });
    this.imeEl.addEventListener('focus', () => {
      this.focused = true;
      this.shell.classList.add('is-focused');
      this.onFocusChange?.(true);
      this.schedulePaint();
    });
    this.imeEl.addEventListener('blur', () => {
      this.focused = false;
      this.shell.classList.remove('is-focused');
      this.onFocusChange?.(false);
      this.schedulePaint();
    });

    this.scrollerEl.addEventListener('scroll', () => {
      this.scrollTop = this.scrollerEl.scrollTop;
      this.schedulePaint();
      this.onScroll?.();
    }, { passive: true });

    this.shell.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    this.scrollerEl.addEventListener('pointermove', (e) => this._onPointerMove(e));
    this.scrollerEl.addEventListener('pointerup', (e) => this._endDrag(e));
    this.scrollerEl.addEventListener('pointercancel', (e) => this._endDrag(e));
    this.gutterEl.addEventListener('pointerdown', (e) => {
      const rect = this.scrollerEl.getBoundingClientRect();
      const row = Math.floor((e.clientY - rect.top + this.scrollTop) / this.lineH);
      const total = Math.max(1, this.layout.totalRows);
      const info = this.layout.rowInfo(Math.max(0, Math.min(total - 1, row)), this.model.lines);
      this._selectLineAt(info.line);
      this.focus();
      e.preventDefault();
    });
    this.shell.addEventListener('wheel', (e) => this._onWheel(e), { passive: false });

    this.resizeObs = new ResizeObserver(() => {
      if (this.destroyed) return;
      this.queueResize();
    });
    this.resizeObs.observe(this.shell);
  }

  private _resizeQueued = false;
  private queueResize(): void {
    if (this._resizeQueued) return;
    this._resizeQueued = true;
    requestAnimationFrame(() => {
      this._resizeQueued = false;
      if (!this.destroyed) this.resize();
    });
  }

  private _applySettingsToDom(): void {
    const s = this.opt;
    this.shell.style.setProperty('--ed-font-size', `${s.fontSize}px`);
    this.shell.style.setProperty('--ed-font-family', FONT_STACKS[s.fontFamily]);
    this.shell.style.setProperty('--ed-letter-spacing', `${s.letterSpacing}em`);
    this.shell.dataset.paperWidth = s.paperWidth;
    this.shell.classList.toggle('focus-dim', !!s.focusDim);
  }

  private _refreshMetrics(): void {
    const s = this.opt;
    this.fontSize = s.fontSize;
    this.letterPx = s.letterSpacing * s.fontSize;
    this.lineH = Math.max(16, Math.round(s.fontSize * s.lineHeight));
    this.caretH = Math.round(s.fontSize * 1.3);
    this.cpCache.clear();
    try {
      this.ctx.font = `${s.fontSize}px ${FONT_STACKS[s.fontFamily]}`;
    } catch {
      // 某些环境不支持字体简写，使用默认
    }
    setCharMeasurer((cp) => this._measureCp(cp));
    this.spaceW = this._measureCp(32);
    if (!(this.spaceW > 0 && this.spaceW < 100)) this.spaceW = s.fontSize * 0.5;
    setCharMeasurer((cp) => this._measureCp(cp));
    this.shell.style.setProperty('--line-h', `${this.lineH}px`);
  }

  private _measureCp(cp: number): number {
    let w = this.cpCache.get(cp);
    if (w != null) return w;
    if (cp === 9) {
      w = this.spaceW * (this.opt.tabSize || 4);
      this.cpCache.set(cp, w);
      return w;
    }
    let raw = 0;
    try {
      raw = this.ctx.measureText(String.fromCodePoint(cp)).width;
    } catch {
      raw = 0;
    }
    if (!(raw > 0) && cp !== 32) {
      const cols = (cp >= 0x2e80 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xff00 && cp <= 0xffef) ? 2 : 1;
      raw = this.spaceW * cols;
    }
    w = raw + (raw > 0 ? this.letterPx : 0);
    this.cpCache.set(cp, w);
    return w;
  }

  // ---------------- 布局 ----------------

  resize(): void {
    if (this.destroyed) return;
    const vw = this.rowsViewport.clientWidth || this.shell.clientWidth || 800;
    const vh = this.scrollerEl.clientHeight || this.shell.clientHeight || 500;
    this.viewportW = Math.max(100, vw);
    this.viewportH = Math.max(80, vh);
    const oldVW = this.viewportW;
    this._updateGutterWidth();
    const avail = Math.max(120, this.viewportW - PAD_LEFT - PAD_RIGHT);
    const changed = Math.abs(avail - this.textW) > 0.5 || this.windowStart < 0;
    this.textW = avail;
    this.rebuildLayout();
    this.schedulePaint(true);
  }

  private _updateGutterWidth(): void {
    if (!this.opt.showLineNumbers) {
      this.gutterW = 0;
    } else {
      const digits = Math.max(3, String(Math.max(1, this.layout.totalRows || this.model.lineCount)).length);
      this.gutterW = Math.round(Math.max(52, Math.min(112, digits * this.spaceW + 34)));
    }
    this.shell.style.setProperty('--gutter-w', `${this.gutterW}px`);
    this.shell.classList.toggle('no-gutter', this.gutterW === 0);
  }

  private rebuildLayout(): void {
    const allowed = wrapAllowed(this.model.lineCount, this.model.totalChars);
    this.effectiveWrap = this.wrapDesired && allowed;
    this.layout.rebuild(this.model.lines, this.textW, this.effectiveWrap, this.opt.tabSize || 4, this.spaceW);
    this._updateGutterWidth();
    this.spacerEl.style.height = `${Math.max(1, this.layout.totalRows) * this.lineH}px`;
    this.windowStart = -1;
    this.windowEnd = -1;
    this.windowDirty = true;
    this._maxScrollDirty = true;
  }

  private _maxScrollDirty = true;

  private _afterModelEdit(source: 'edit' | 'undo' | 'redo' | 'bulk'): void {
    const change = this.model.lastChange;
    const allowed = wrapAllowed(this.model.lineCount, this.model.totalChars);
    this.effectiveWrap = this.wrapDesired && allowed;
    if (this.wrapDesired && allowed) {
      if (this.effectiveWrap && change.kind === 'edit' && this.layout.wrap) {
        this.layout.applyEdit(change.startLine, change.oldLineCount, change.newLines);
        this.spacerEl.style.height = `${Math.max(1, this.layout.totalRows) * this.lineH}px`;
        this._updateGutterWidth();
        this.windowDirty = true;
        this._maxScrollDirty = true;
      } else {
        this.rebuildLayout();
      }
    } else {
      optionsApplyNoWrap(this.layout, change, this.model);
      this.effectiveWrap = false;
      this.spacerEl.style.height = `${Math.max(1, this.layout.totalRows) * this.lineH}px`;
      this._updateGutterWidth();
      this.windowDirty = true;
      this._maxScrollDirty = true;
    }
    if (source === 'edit') this._markTyping();
    this.anchor = null;
    this.cursor = this.model.clampPos(this.cursor);
    this.goalCol = null;
    this.ensureCursorVisible(false);
    this.schedulePaint(true);
    this.onCursor?.();
    this.onChange?.(source);
  }

  private _markTyping(): void {
    this.typing = true;
    if (this.typingTimer) window.clearTimeout(this.typingTimer);
    this.typingTimer = window.setTimeout(() => {
      this.typing = false;
      this.typingTimer = null;
      if (!this.destroyed) this.schedulePaint();
    }, 500);
  }

  private _setCursor(pos: Pos, extend = false, keepGoal = false, center = false): void {
    const old = this.cursor;
    const next = this.model.clampPos(pos);
    if (extend) {
      if (!this.anchor) this.anchor = { ...old };
    } else {
      this.anchor = null;
    }
    this.cursor = next;
    if (!keepGoal) this.goalCol = null;
    this.ensureCursorVisible(center || this.opt.typewriter);
    this.schedulePaint();
    this.onCursor?.();
  }

  // ---------------- 选区与编辑 ----------------

  getSelectionRange(): SelRange | null {
    if (!this.anchor) return null;
    const a = this.anchor, b = this.cursor;
    if (a.line === b.line && a.col === b.col) return null;
    if (a.line < b.line || (a.line === b.line && a.col < b.col)) return { start: { ...a }, end: { ...b } };
    return { start: { ...b }, end: { ...a } };
  }

  getSelectedText(): string {
    const r = this.getSelectionRange();
    if (!r) return '';
    const { start, end } = r;
    if (start.line === end.line) return this.model.lineAt(start.line).slice(start.col, end.col);
    const out: string[] = [];
    out.push(this.model.lineAt(start.line).slice(start.col));
    for (let l = start.line + 1; l < end.line; l++) out.push(this.model.lineAt(l));
    out.push(this.model.lineAt(end.line).slice(0, end.col));
    return out.join('\n');
  }

  getText(): string {
    return this.model.getText();
  }

  selectAll(): void {
    const last = this.model.lineCount - 1;
    this.anchor = { line: 0, col: 0 };
    this.cursor = { line: last, col: this.model.lineAt(last).length };
    this.goalCol = null;
    this.ensureCursorVisible(false);
    this.schedulePaint();
    this.onCursor?.();
  }

  setCursor(pos: Pos, extend = false): void {
    this._setCursor(pos, extend);
  }

  private _selectionOrCursor(): { start: Pos; end: Pos } {
    const r = this.getSelectionRange();
    return r || { start: { ...this.cursor }, end: { ...this.cursor } };
  }

  private _replaceSelection(text: string, source: 'edit' | 'undo' | 'redo' | 'bulk' = 'edit', autoIndent = false): void {
    const { start, end } = this._selectionOrCursor();
    let repl = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (autoIndent && repl.startsWith('\n') && getLang(this.language).autoIndent) {
      const before = this.model.lineAt(start.line).slice(0, start.col);
      const m = /^[ \t]*/.exec(before);
      const indent = m ? m[0] : '';
      repl = '\n' + indent + repl.slice(1);
    }
    const beforeCursor = { ...this.cursor };
    const res = this.model.applyEdit(start.line, start.col, end.line, end.col, repl, beforeCursor);
    this.anchor = null;
    this.cursor = { line: res.endLine, col: res.endCol };
    this._afterModelEdit(source);
  }

  insertText(text: string): void {
    if (!text) return;
    this._replaceSelection(text, 'edit');
  }

  deleteSelection(): boolean {
    const r = this.getSelectionRange();
    if (!r) return false;
    this._replaceSelection('', 'edit');
    return true;
  }

  applyReplacement(start: Pos, end: Pos, replacement: string, _source = 'bulk'): void {
    const s = this.model.clampPos(start);
    const e = this.model.clampPos(end);
    const beforeCursor = { ...this.cursor };
    const res = this.model.applyEdit(s.line, s.col, e.line, e.col, replacement, beforeCursor);
    this.anchor = null;
    this.cursor = { line: res.endLine, col: res.endCol };
    this._afterModelEdit('bulk');
  }

  undo(): void {
    const res = this.model.undo();
    if (!res) return;
    this.anchor = null;
    this.cursor = this.model.clampPos(res.pos);
    this._afterModelEdit('undo');
  }

  redo(): void {
    const res = this.model.redo();
    if (!res) return;
    this.anchor = null;
    this.cursor = this.model.clampPos(res.pos);
    this._afterModelEdit('redo');
  }

  private _deleteBackward(byWord = false): void {
    if (this.deleteSelection()) return;
    const p = this.cursor;
    if (p.col > 0) {
      let np = this._prevWordPos(p);
      if (!byWord) {
        const line = this.model.lineAt(p.line);
        let col = p.col - 1;
        if (col > 0 && isLowSurrogate(line.charCodeAt(col)) && isHighSurrogate(line.charCodeAt(col - 1))) col--;
        np = { line: p.line, col };
      }
      const s = this.model.clampPos(np);
      const beforeCursor = { ...this.cursor };
      this.model.applyEdit(s.line, s.col, p.line, p.col, '', beforeCursor);
      this.cursor = s;
      this._afterModelEdit('edit');
    } else if (p.line > 0) {
      const prevLen = this.model.lineAt(p.line - 1).length;
      const beforeCursor = { ...this.cursor };
      this.model.applyEdit(p.line - 1, prevLen, p.line, 0, '', beforeCursor);
      this.cursor = { line: p.line - 1, col: prevLen };
      this._afterModelEdit('edit');
    }
  }

  private _deleteForward(byWord = false): void {
    if (this.deleteSelection()) return;
    const p = this.cursor;
    const line = this.model.lineAt(p.line);
    if (p.col < line.length) {
      let np: Pos;
      if (byWord) {
        np = this._nextWordPos(p);
      } else {
        let col = p.col + 1;
        if (col < line.length && isHighSurrogate(line.charCodeAt(col - 1)) && isLowSurrogate(line.charCodeAt(col))) col++;
        np = { line: p.line, col };
      }
      const beforeCursor = { ...this.cursor };
      this.model.applyEdit(p.line, p.col, np.line, np.col, '', beforeCursor);
      this.cursor = p;
      this._afterModelEdit('edit');
    } else if (p.line < this.model.lineCount - 1) {
      const beforeCursor = { ...this.cursor };
      this.model.applyEdit(p.line, p.col, p.line + 1, 0, '', beforeCursor);
      this.cursor = p;
      this._afterModelEdit('edit');
    }
  }

  private _prevWordPos(p: Pos): Pos {
    let { line, col } = p;
    if (col === 0) {
      if (line === 0) return { line: 0, col: 0 };
      line--;
      return { line, col: this.model.lineAt(line).length };
    }
    const s = this.model.lineAt(line);
    col--;
    while (col > 0 && /\s/.test(s[col])) col--;
    while (col > 0 && !/\s/.test(s[col - 1])) col--;
    return { line, col };
  }

  private _nextWordPos(p: Pos): Pos {
    let { line, col } = p;
    const s = this.model.lineAt(line);
    if (col >= s.length) {
      if (line >= this.model.lineCount - 1) return { line, col: s.length };
      return { line: line + 1, col: 0 };
    }
    col++;
    while (col < s.length && !/\s/.test(s[col])) col++;
    while (col < s.length && /\s/.test(s[col])) col++;
    return { line, col };
  }

  private _indentSelection(outdent: boolean): void {
    const r = this.getSelectionRange();
    const tab = ' '.repeat(this.opt.tabSize || 4);
    if (!r) {
      if (outdent) {
        const p = this.cursor;
        const lineText = this.model.lineAt(p.line);
        const before = lineText.slice(0, p.col);
        const m = /([ ]+)$/.exec(before);
        if (!m) return;
        const del = Math.min((this.opt.tabSize || 4), m[1].length);
        const beforeCursor = { ...this.cursor };
        this.model.applyEdit(p.line, p.col - del, p.line, p.col, '', beforeCursor);
        this.cursor = { line: p.line, col: p.col - del };
        this._afterModelEdit('edit');
        return;
      }
      const x = this.layout.xOfPos(this.cursor, this.model.lines);
      const cols = Math.max(0, Math.round(x / Math.max(1, this.spaceW)));
      const need = (this.opt.tabSize || 4) - (cols % (this.opt.tabSize || 4));
      this._replaceSelection(' '.repeat(need), 'edit');
      return;
    }
    const startLine = r.start.line;
    const endLine = r.end.col === 0 && r.end.line > r.start.line ? r.end.line - 1 : r.end.line;
    const edits: Array<{ startLine: number; startCol: number; endLine: number; endCol: number; replacement: string }> = [];
    for (let l = startLine; l <= endLine; l++) {
      const text = this.model.lineAt(l);
      if (outdent) {
        const m = /^ {1,}/.exec(text);
        if (m) {
          const del = Math.min(this.opt.tabSize || 4, m[0].length);
          edits.push({ startLine: l, startCol: 0, endLine: l, endCol: del, replacement: '' });
        }
      } else {
        edits.push({ startLine: l, startCol: 0, endLine: l, endCol: 0, replacement: tab });
      }
    }
    if (!edits.length) return;
    const beforeCursor = { ...this.cursor };
    this.model.applyEditsGrouped(edits, beforeCursor, beforeCursor);
    // 缩进后保持整行选区，便于连续调整
    this.anchor = { line: startLine, col: 0 };
    this.cursor = { line: endLine, col: this.model.lineAt(endLine).length };
    this._afterModelEdit('bulk');
  }

  // ---------------- 键盘 ----------------

  private _onKeyDown(e: KeyboardEvent): void {
    if (this.destroyed) return;
    if (e.isComposing || e.keyCode === 229 || this.composing) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;

    if (ctrl && e.key === 'Home') { e.preventDefault(); this.goalCol = null; this._setCursor({ line: 0, col: 0 }, shift); return; }
    if (ctrl && e.key === 'End') {
      e.preventDefault();
      const last = this.model.lineCount - 1;
      this.goalCol = null;
      this._setCursor({ line: last, col: this.model.lineAt(last).length }, shift);
      return;
    }
    if (ctrl && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const p = e.key === 'ArrowLeft' ? this._prevWordPos(this.cursor) : this._nextWordPos(this.cursor);
      this._setCursor(p, shift);
      return;
    }
    if (ctrl) return; // 应用级 Ctrl 组合交给全局快捷键

    switch (e.key) {
      case 'ArrowLeft': {
        e.preventDefault();
        const r = this.getSelectionRange();
        if (r && !shift) { this.goalCol = null; this._setCursor(r.start, false); return; }
        let { line, col } = this.cursor;
        if (col > 0) {
          const s = this.model.lineAt(line);
          col--;
          if (col > 0 && isLowSurrogate(s.charCodeAt(col)) && isHighSurrogate(s.charCodeAt(col - 1))) col--;
        } else if (line > 0) {
          line--;
          col = this.model.lineAt(line).length;
        }
        this.goalCol = null;
        this._setCursor({ line, col }, shift);
        return;
      }
      case 'ArrowRight': {
        e.preventDefault();
        const r = this.getSelectionRange();
        if (r && !shift) { this.goalCol = null; this._setCursor(r.end, false); return; }
        let { line, col } = this.cursor;
        const s = this.model.lineAt(line);
        if (col < s.length) {
          col++;
          if (col < s.length && isHighSurrogate(s.charCodeAt(col - 1)) && isLowSurrogate(s.charCodeAt(col))) col++;
        } else if (line < this.model.lineCount - 1) {
          line++;
          col = 0;
        }
        this.goalCol = null;
        this._setCursor({ line, col }, shift);
        return;
      }
      case 'ArrowUp':
        e.preventDefault();
        this._moveVertical(-1, shift);
        return;
      case 'ArrowDown':
        e.preventDefault();
        this._moveVertical(1, shift);
        return;
      case 'PageUp':
        e.preventDefault();
        this._moveVertical(-Math.max(1, Math.floor(this.viewportH / this.lineH) - 1), shift);
        return;
      case 'PageDown':
        e.preventDefault();
        this._moveVertical(Math.max(1, Math.floor(this.viewportH / this.lineH) - 1), shift);
        return;
      case 'Home': {
        e.preventDefault();
        const r = this.layout.rowOf(this.cursor);
        const info = this.layout.rowInfo(r, this.model.lines);
        this.goalCol = null;
        this._setCursor({ line: info.line, col: this.effectiveWrap ? info.start : 0 }, shift);
        return;
      }
      case 'End': {
        e.preventDefault();
        const r = this.layout.rowOf(this.cursor);
        const info = this.layout.rowInfo(r, this.model.lines);
        this.goalCol = null;
        this._setCursor({ line: info.line, col: this.effectiveWrap ? info.end : this.model.lineAt(info.line).length }, shift);
        return;
      }
      case 'Enter':
        e.preventDefault();
        this._replaceSelection('\n', 'edit', true);
        return;
      case 'Tab':
        e.preventDefault();
        this._indentSelection(shift);
        return;
      case 'Backspace':
        e.preventDefault();
        this._deleteBackward(false);
        return;
      case 'Delete':
        e.preventDefault();
        this._deleteForward(false);
        return;
      default:
        // 可打印字符与输入法由 textarea 处理
        return;
    }
  }

  private _moveVertical(delta: number, extend: boolean): void {
    const lines = this.model.lines;
    const total = this.layout.totalRows;
    if (total <= 0) return;
    if (this.goalCol == null) this.goalCol = this.cursor.col;
    const row = this.layout.rowOf(this.cursor);
    const targetRow = Math.max(0, Math.min(total - 1, row + delta));
    if (this.effectiveWrap) {
      const info = this.layout.rowInfo(targetRow, lines);
      let col = this.goalCol;
      if (col < info.start) col = info.start;
      else if (col > info.end) col = info.end;
      this._setCursor({ line: info.line, col }, extend, true, this.opt.typewriter);
    } else {
      const line = Math.max(0, Math.min(lines.length - 1, targetRow));
      const col = Math.max(0, Math.min(lines[line].length, this.goalCol));
      this._setCursor({ line, col }, extend, true, this.opt.typewriter);
    }
  }

  private _onInput(): void {
    if (this.composing) return;
    const val = this.imeEl.value;
    if (!val) return;
    this.imeEl.value = '';
    this.insertText(val);
  }

  // ---------------- 鼠标与滚轮 ----------------

  private _posFromEvent(e: PointerEvent | MouseEvent): Pos {
    const rect = this.rowsViewport.getBoundingClientRect();
    const x = e.clientX - rect.left + this.scrollLeft - PAD_LEFT;
    const y = e.clientY - rect.top + this.scrollTop;
    const total = Math.max(1, this.layout.totalRows);
    const row = Math.max(0, Math.min(total - 1, Math.floor(y / this.lineH)));
    return this.layout.posFromX(row, x, this.model.lines);
  }

  private lastClickTime = 0;
  private lastClickX = 0;
  private lastClickY = 0;
  private clickCount = 0;

  private _onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('.ed-ime') || target.closest('.ed-gutter')) return;
    e.preventDefault();
    this.focus();
    const pos = this._posFromEvent(e);
    const now = performance.now();
    if (now - this.lastClickTime < 380 && Math.abs(e.clientX - this.lastClickX) < 6 && Math.abs(e.clientY - this.lastClickY) < 6) {
      this.clickCount = Math.min(3, this.clickCount + 1);
    } else {
      this.clickCount = 1;
    }
    this.lastClickTime = now;
    this.lastClickX = e.clientX;
    this.lastClickY = e.clientY;
    if (this.clickCount >= 3) {
      this._selectLineAt(pos.line);
    } else if (this.clickCount === 2) {
      this._selectWordAt(pos);
    } else {
      this.anchor = { ...pos };
      this.cursor = pos;
      this.goalCol = null;
    }
    this.dragging = true;
    this.dragPointerId = e.pointerId;
    try { this.scrollerEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    this.schedulePaint();
    this.onCursor?.();
  }

  private _onPointerMove(e: PointerEvent): void {
    if (!this.dragging || e.pointerId !== this.dragPointerId) return;
    const rect = this.scrollerEl.getBoundingClientRect();
    // 拖出视口时自动滚动
    if (e.clientY < rect.top + 8) {
      this.scrollerEl.scrollTop = Math.max(0, this.scrollerEl.scrollTop - 3 * this.lineH);
      this.scrollTop = this.scrollerEl.scrollTop;
    } else if (e.clientY > rect.bottom - 8) {
      const max = Math.max(0, this.layout.totalRows * this.lineH - this.viewportH);
      this.scrollerEl.scrollTop = Math.min(max, this.scrollerEl.scrollTop + 3 * this.lineH);
      this.scrollTop = this.scrollerEl.scrollTop;
    }
    const pos = this._posFromEvent(e);
    this.cursor = pos;
    this.schedulePaint();
    this.onCursor?.();
  }

  private _endDrag(e: PointerEvent): void {
    if (!this.dragging || e.pointerId !== this.dragPointerId) return;
    this.dragging = false;
    try { this.scrollerEl.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (this.anchor && this.anchor.line === this.cursor.line && this.anchor.col === this.cursor.col) this.anchor = null;
    this.schedulePaint();
  }

  private _selectWordAt(pos: Pos): void {
    const line = this.model.lineAt(pos.line);
    if (!line.length) {
      this.anchor = { line: pos.line, col: 0 };
      this.cursor = { line: pos.line, col: 0 };
      return;
    }
    let i = Math.max(0, Math.min(line.length - 1, pos.col));
    const code = line.charCodeAt(i);
    if (isLowSurrogate(code) && i > 0) i--;
    const c0 = line.charCodeAt(i);
    if (isCjkCode(c0)) {
      let s = i, e = i + 1;
      while (s > 0 && isCjkCode(line.charCodeAt(s - 1))) s--;
      while (e < line.length && isCjkCode(line.charCodeAt(e))) e++;
      this.anchor = { line: pos.line, col: s };
      this.cursor = { line: pos.line, col: e };
    } else if (isWordCode(c0)) {
      let s = i, e = i + 1;
      while (s > 0 && isWordCode(line.charCodeAt(s - 1))) s--;
      while (e < line.length && isWordCode(line.charCodeAt(e))) e++;
      this.anchor = { line: pos.line, col: s };
      this.cursor = { line: pos.line, col: e };
    } else {
      const len = isHighSurrogate(c0) && isLowSurrogate(line.charCodeAt(i + 1)) ? 2 : 1;
      this.anchor = { line: pos.line, col: i };
      this.cursor = { line: pos.line, col: Math.min(line.length, i + len) };
    }
  }

  private _selectLineAt(lineNo: number): void {
    const line = Math.max(0, Math.min(this.model.lineCount - 1, lineNo));
    this.anchor = { line, col: 0 };
    if (line < this.model.lineCount - 1) this.cursor = { line: line + 1, col: 0 };
    else this.cursor = { line, col: this.model.lineAt(line).length };
    this.goalCol = null;
    this.schedulePaint();
    this.onCursor?.();
  }

  private _onWheel(e: WheelEvent): void {
    if (this.effectiveWrap) return;
    const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
    if (!dx) return;
    e.preventDefault();
    this.setScrollLeft(this.scrollLeft + dx);
  }

  private setScrollLeft(v: number): void {
    this.scrollLeft = Math.max(0, Math.min(this.maxScrollX, v));
    this.schedulePaint();
  }

  // ---------------- 剪贴板 ----------------

  async copy(): Promise<string> {
    const r = this.getSelectionRange();
    let text: string;
    if (r) text = this.getSelectedText();
    else text = this.model.lineAt(this.cursor.line) + '\n';
    if (text) {
      await window.cj.clip.writeText(text);
      this.onCopy?.(text, !r);
    }
    return text;
  }

  async cut(): Promise<string> {
    let r = this.getSelectionRange();
    if (!r) {
      const line = this.cursor.line;
      const len = this.model.lineAt(line).length;
      const end = line < this.model.lineCount - 1 ? { line: line + 1, col: 0 } : { line, col: len };
      r = { start: { line, col: 0 }, end };
    }
    const text = this._rangeText(r.start, r.end);
    await window.cj.clip.writeText(text);
    this.applyReplacement(r.start, r.end, '', 'bulk');
    this.onCopy?.(text, false);
    return text;
  }

  async paste(): Promise<void> {
    const text = await window.cj.clip.readText();
    if (text) this.insertText(String(text));
  }

  private _rangeText(start: Pos, end: Pos): string {
    if (start.line === end.line) return this.model.lineAt(start.line).slice(start.col, end.col);
    const out: string[] = [this.model.lineAt(start.line).slice(start.col)];
    for (let l = start.line + 1; l < end.line; l++) out.push(this.model.lineAt(l));
    out.push(this.model.lineAt(end.line).slice(0, end.col));
    return out.join('\n');
  }

  // ---------------- 查找高亮 ----------------

  setSearch(matches: SearchMatch[], currentIndex: number): void {
    this.searchMatches = matches || [];
    this.searchCurrent = currentIndex;
    this.searchLineMap.clear();
    const map = this.searchLineMap;
    for (let idx = 0; idx < this.searchMatches.length; idx++) {
      const m = this.searchMatches[idx];
      const first = Math.max(0, m.startLine);
      const last = Math.max(first, m.endLine);
      for (let l = first; l <= last; l++) {
        const from = l === first ? m.startCol : 0;
        const to = l === last ? m.endCol : Number.MAX_SAFE_INTEGER;
        let arr = map.get(l);
        if (!arr) { arr = []; map.set(l, arr); }
        arr.push({ from, to, idx });
      }
    }
    this.schedulePaint();
  }

  clearSearch(): void {
    this.searchMatches = [];
    this.searchCurrent = -1;
    this.searchLineMap.clear();
    this.schedulePaint();
  }

  // ---------------- 滚动与定位 ----------------

  scrollToRow(row: number, center = false): void {
    const maxScroll = Math.max(0, Math.max(0, this.layout.totalRows) * this.lineH - this.viewportH);
    let top = row * this.lineH;
    if (center) top = top - this.viewportH / 2 + this.lineH / 2;
    else top = top - 2 * this.lineH;
    top = Math.max(0, Math.min(maxScroll, top));
    this.scrollerEl.scrollTop = top;
    this.scrollTop = top;
    this.schedulePaint();
  }

  getScrollRow(): number {
    return Math.max(0, Math.round(this.scrollTop / this.lineH));
  }

  getScrollFraction(): number {
    const max = Math.max(0, this.layout.totalRows * this.lineH - this.viewportH);
    if (max <= 0) return 0;
    return Math.max(0, Math.min(1, this.scrollTop / max));
  }

  /** 由 App 批量改写 TextModel（如「全部替换」的分组撤销）后通知编辑器重建布局与覆盖层。 */
  notifyModelBulkChange(cursorAfter?: Pos): void {
    if (this.destroyed) return;
    this.cursor = this.model.clampPos(cursorAfter || this.cursor);
    this.anchor = null;
    this.goalCol = null;
    this._afterModelEdit('bulk');
  }

  private ensureCursorVisible(center = false): void {
    if (!this.viewportH || !this.layout.totalRows) return;
    const totalH = this.layout.totalRows * this.lineH;
    const row = this.layout.rowOf(this.cursor);
    const y = row * this.lineH;
    const maxScroll = Math.max(0, totalH - this.viewportH);
    let top = this.scrollTop;
    if (center || this.opt.typewriter) {
      top = y - this.viewportH / 2 + this.lineH / 2;
    } else if (y < this.scrollTop + this.lineH * 0.4) {
      top = y - 3 * this.lineH;
    } else if (y + this.lineH > this.scrollTop + this.viewportH - 2) {
      top = y + this.lineH - this.viewportH + 4 * this.lineH;
    }
    top = Math.max(0, Math.min(maxScroll, top));
    if (Math.abs(top - this.scrollTop) > 0.5) {
      this.scrollTop = top;
      this.scrollerEl.scrollTop = top;
    }
    if (!this.effectiveWrap && this.layout.maxLineLength > 0) {
      const xPos = this.layout.xOfPos(this.cursor, this.model.lines);
      const visible = this.viewportW - PAD_LEFT - PAD_RIGHT;
      // 依据当前行实际宽度更新可滚动上限
      const lineW = this.layout.widthBetween(this.model.lineAt(this.cursor.line), 0, this.model.lineAt(this.cursor.line).length);
      const maxX = Math.max(0, lineW - visible + 48);
      if (xPos - this.scrollLeft < 0) this.scrollLeft = Math.max(0, xPos - 12);
      else if (xPos - this.scrollLeft > visible) this.scrollLeft = Math.min(maxX, xPos - visible + 24);
      this.scrollLeft = Math.max(0, Math.min(Math.max(this.maxScrollX, maxX), this.scrollLeft));
      this._maxScrollDirty = true;
    }
  }

  revealPos(pos: Pos, center = false): void {
    const p = this.model.clampPos(pos);
    const row = this.layout.rowOf(p);
    this.scrollToRow(row, center);
    if (!this.effectiveWrap) {
      const xPos = this.layout.xOfPos(p, this.model.lines);
      const visible = this.viewportW - PAD_LEFT - PAD_RIGHT;
      if (xPos < this.scrollLeft + 10 || xPos > this.scrollLeft + visible - 10) {
        this.scrollLeft = Math.max(0, Math.min(Math.max(0, xPos - visible / 2), Math.max(0, xPos)));
      }
    }
    this.schedulePaint();
  }

  gotoLine(line: number): void {
    const l = Math.max(0, Math.min(this.model.lineCount - 1, Math.floor(line) || 0));
    this.anchor = null;
    this.cursor = { line: l, col: 0 };
    this.goalCol = null;
    const row = this.layout.rowOf(this.cursor);
    const totalH = this.layout.totalRows * this.lineH;
    const maxScroll = Math.max(0, totalH - this.viewportH);
    const top = Math.max(0, Math.min(maxScroll, row * this.lineH - 3 * this.lineH));
    this.scrollTop = top;
    this.scrollerEl.scrollTop = top;
    this.scrollLeft = 0;
    this.schedulePaint(true);
    this.onCursor?.();
    this.focus();
  }

  // ---------------- 设置与生命周期 ----------------

  updateSettings(patch: Partial<EditorSettings>, language?: string): void {
    const prev = this.opt;
    this.opt = { ...this.opt, ...patch };
    if (language) this.language = language;
    const metricsChanged = prev.fontSize !== this.opt.fontSize || prev.fontFamily !== this.opt.fontFamily || prev.lineHeight !== this.opt.lineHeight || prev.letterSpacing !== this.opt.letterSpacing || prev.showLineNumbers !== this.opt.showLineNumbers || prev.tabSize !== this.opt.tabSize;
    this._applySettingsToDom();
    if (metricsChanged) {
      const keepRow = this.layout.rowOf(this.cursor);
      this._refreshMetrics();
      this.rebuildLayout();
      this.scrollToRow(keepRow, false);
      this.ensureCursorVisible(false);
    } else {
      this.windowDirty = true;
      this._maxScrollDirty = true;
      const dimChanged = prev.focusDim !== this.opt.focusDim;
      if (dimChanged) this.windowDirty = true;
    }
    this.schedulePaint(true);
  }

  setLanguage(lang: string): void {
    this.language = lang;
    this.windowDirty = true;
    this.schedulePaint(true);
  }

  focus(): void {
    if (this.destroyed) return;
    try { this.imeEl.focus({ preventScroll: true }); } catch { this.imeEl.focus(); }
  }

  blur(): void {
    try { this.imeEl.blur(); } catch { /* ignore */ }
  }

  isFocused(): boolean {
    return this.focused;
  }

  // ---------------- 绘制 ----------------

  schedulePaint(rowsDirty = false): void {
    if (rowsDirty) this.windowDirty = true;
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      if (!this.destroyed) this.paint();
    });
  }

  /** 立即绘制（同步）：用于首帧/E2E 与 resize 后的确定性更新。 */
  paint(): void {
    if (this.destroyed) return;
    const lines = this.model.lines;
    const totalRows = Math.max(1, this.layout.totalRows);
    const totalH = totalRows * this.lineH;
    const maxScroll = Math.max(0, totalH - this.viewportH);
    if (this.scrollTop > maxScroll) {
      this.scrollTop = maxScroll;
      if (this.scrollerEl.scrollTop !== maxScroll) this.scrollerEl.scrollTop = maxScroll;
    }
    const spacerH = `${totalH}px`;
    if (this.spacerEl.style.height !== spacerH) this.spacerEl.style.height = spacerH;

    const firstVisible = Math.max(0, Math.floor(this.scrollTop / this.lineH));
    const lastVisible = Math.max(firstVisible, Math.min(totalRows - 1, Math.ceil((this.scrollTop + this.viewportH) / this.lineH)));

    const winStart = Math.max(0, firstVisible - OVERSCAN);
    const winEnd = Math.min(totalRows, lastVisible + 1 + OVERSCAN);
    const dimLine = this.opt.focusDim ? this.cursor.line : -2;
    const needRebuild = this.windowDirty || winStart !== this.windowStart || winEnd !== this.windowEnd || dimLine !== this.dimLineForRows;
    if (needRebuild) {
      this._renderRows(winStart, winEnd, dimLine);
      this.windowStart = winStart;
      this.windowEnd = winEnd;
      this.windowDirty = false;
      this.dimLineForRows = dimLine;
      this._maxScrollDirty = true;
      if (this._maxScrollDirty) {
        this.maxScrollX = this.windowMaxScrollX;
        if (this.scrollLeft > this.maxScrollX) this.scrollLeft = this.maxScrollX;
      }
    }

    // 行层位置：窗口跟随滚动
    this.rowsEl.style.transform = `translate3d(${-this.scrollLeft}px, ${winStart * this.lineH - this.scrollTop}px, 0)`;
    this.rowsEl.style.setProperty('--tab-size', String(this.opt.tabSize || 4));

    // 行号层（只渲染可见行）
    this._renderGutter(firstVisible, lastVisible, lines);

    // 覆盖层：当前行、选区、搜索命中、光标
    this._renderOverlay(firstVisible, lastVisible, lines);
    this._positionIme();
  }

  private _rowsHtmlCache = '';

  private _renderRows(winStart: number, winEnd: number, dimLine: number): void {
    const lines = this.model.lines;
    const rows: string[] = [];
    let maxWidthPx = 0;
    for (let r = winStart; r < winEnd; r++) {
      const info = this.layout.rowInfo(r, lines);
      const line = lines[info.line] || '';
      const seg = line.slice(info.start, info.end);
      const tokens = highlightSegment(seg, this.language);
      let html = '';
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t.cls) html += `<span class="tk-${t.cls}">${esc(t.text)}</span>`;
        else html += esc(t.text);
      }
      if (!seg.length) html = '&#8203;';
      const wpx = this.layout.widthBetween(line, info.start, info.end) + PAD_LEFT + PAD_RIGHT;
      if (wpx > maxWidthPx) maxWidthPx = wpx;
      const curCls = this.opt.focusDim && info.line === dimLine ? ' is-current' : '';
      rows.push(`<div class="ed-row${curCls}" style="top:${(r - winStart) * this.lineH}px;height:${this.lineH}px;line-height:${this.lineH}px;padding-left:${PAD_LEFT}px;padding-right:${PAD_RIGHT}px">${html}</div>`);
    }
    const html = rows.join('');
    if (html !== this._rowsHtmlCache) {
      this.rowsEl.innerHTML = html;
      this._rowsHtmlCache = html;
    }
    // 行层需要至少视口宽度，避免行高亮被裁切；文本节点宽度由 white-space: pre 撑开
    this.windowMaxScrollX = Math.max(0, maxWidthPx - this.viewportW + 10);
  }

  private _renderGutter(firstRow: number, lastRow: number, lines: string[]): void {
    if (this.gutterW === 0) {
      this.gutterInner.innerHTML = '';
      return;
    }
    const activeLine = this.cursor.line;
    const out: string[] = [];
    let lastLineShown = -1;
    for (let r = firstRow; r <= lastRow; r++) {
      const info = this.layout.rowInfo(r, lines);
      let label = '';
      if (info.line !== lastLineShown) {
        lastLineShown = info.line;
        label = String(info.line + 1);
      }
      if (!label) continue;
      const y = r * this.lineH - this.scrollTop;
      out.push(`<div class="ed-gutter-row${info.line === activeLine ? ' is-active' : ''}" style="top:${y}px;height:${this.lineH}px;line-height:${this.lineH}px">${label}</div>`);
    }
    this.gutterInner.innerHTML = out.join('');
  }

  private _renderOverlay(firstRow: number, lastRow: number, lines: string[]): void {
    const out: string[] = [];
    const yOf = (row: number) => row * this.lineH - this.scrollTop;

    // 当前行高亮（整行所有视觉行）
    const curLine = this.cursor.line;
    const curRowStart = this.layout.wrap && this.layout.lineRowStart ? this.layout.lineRowStart[curLine] : curLine;
    const curRowEnd = this.layout.wrap && this.layout.lineRowStart ? this.layout.lineRowStart[curLine + 1] - 1 : curLine;
    for (let r = Math.max(firstRow, curRowStart); r <= Math.min(lastRow, curRowEnd); r++) {
      out.push(`<div class="ed-active-line" style="top:${yOf(r)}px;height:${this.lineH}px"></div>`);
    }

    // 选区
    const sel = this.getSelectionRange();
    if (sel) {
      for (let r = firstRow; r <= lastRow; r++) {
        const info = this.layout.rowInfo(r, lines);
        const line = info.line;
        if (line < sel.start.line || line > sel.end.line) continue;
        const from = line === sel.start.line ? Math.max(sel.start.col, info.start) : info.start;
        let to = line === sel.end.line ? Math.min(sel.end.col, info.end) : info.end;
        if (line === sel.start.line && line === sel.end.line && sel.start.col >= sel.end.col) continue;
        if (to < from) continue;
        let x1 = this.layout.widthBetween(lines[line], info.start, from);
        let x2 = this.layout.widthBetween(lines[line], info.start, to);
        let width = x2 - x1;
        if (width < 1) {
          // 选中换行符/空行时给一个窄块提示
          if (line < sel.end.line || (line === sel.end.line && sel.end.col > 0 && to >= from)) width = Math.min(6, this.spaceW * 0.6);
          else continue;
        }
        const left = PAD_LEFT + x1 - this.scrollLeft;
        out.push(`<div class="ed-selection" style="left:${left}px;top:${yOf(r)}px;width:${width}px;height:${this.lineH}px"></div>`);
      }
    }

    // 搜索命中
    if (this.searchLineMap.size) {
      for (let r = firstRow; r <= lastRow; r++) {
        const info = this.layout.rowInfo(r, lines);
        const pieces = this.searchLineMap.get(info.line);
        if (!pieces || !pieces.length) continue;
        const line = lines[info.line] || '';
        for (let k = 0; k < pieces.length; k++) {
          const p = pieces[k];
          const from = Math.max(info.start, Math.min(p.from, info.end));
          const to = Math.min(info.end, Math.max(p.to, info.start));
          if (to < from) continue;
          let x1 = this.layout.widthBetween(line, info.start, from);
          let x2 = this.layout.widthBetween(line, info.start, to);
          let width = x2 - x1;
          if (width < 1.5) { width = Math.min(5, this.spaceW * 0.5); }
          const cls = p.idx === this.searchCurrent ? 'ed-match is-current' : 'ed-match';
          out.push(`<div class="${cls}" style="left:${PAD_LEFT + x1 - this.scrollLeft}px;top:${yOf(r)}px;width:${width}px;height:${this.lineH}px"></div>`);
        }
      }
    }

    // 光标（有选区时隐藏）
    if (this.focused && !this.dragging && !sel) {
      const row = this.layout.rowOf(this.cursor);
      if (row >= firstRow - 1 && row <= lastRow + 1) {
        const x = this.layout.xOfPos(this.cursor, lines);
        const top = yOf(row) + (this.lineH - this.caretH) / 2;
        out.push(`<div class="ed-caret${this.typing ? ' typing' : ''}" style="left:${PAD_LEFT + x - this.scrollLeft}px;top:${top}px;height:${this.caretH}px"></div>`);
      }
    }

    this.overlayEl.innerHTML = out.join('');
  }

  private _positionIme(): void {
    if (!this.imeEl) return;
    const row = this.layout.rowOf(this.cursor);
    const x = this.layout.xOfPos(this.cursor, this.model.lines);
    const left = Math.max(0, Math.min(this.viewportW + this.gutterW - 4, this.gutterW + PAD_LEFT + x - this.scrollLeft));
    const top = Math.max(0, Math.min(this.viewportH - 4, row * this.lineH - this.scrollTop));
    this.imeEl.style.left = `${left}px`;
    this.imeEl.style.top = `${top}px`;
    this.imeEl.style.height = `${this.lineH}px`;
    this.imeEl.style.width = '2px';
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.typingTimer) window.clearTimeout(this.typingTimer);
    if (this.resizeObs) this.resizeObs.disconnect();
    setCharMeasurer(null);
    this.container.innerHTML = '';
    this._rowsHtmlCache = '';
    this.searchLineMap.clear();
  }
}

/** 非换行模式下只更新行数（布局 O(1)）；wrap 关闭时不需要逐行重排。 */
function optionsApplyNoWrap(layout: VirtualLayout, change: { kind: string; startLine: number; oldLineCount: number; newLines: string[] }, _model: TextModel): void {
  if (change.kind === 'edit') {
    layout.applyEdit(change.startLine, change.oldLineCount, change.newLines);
  } else {
    layout.lineCount = _model.lineCount;
    layout.totalRows = _model.lineCount;
  }
}