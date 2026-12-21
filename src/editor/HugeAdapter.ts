import type { EditorSettings } from '../core/types';
import { VirtualLayout, setCharMeasurer, displayCols } from '../core/layout';
import { FONT_STACKS, DEFAULT_SETTINGS } from '../core/settings';

export interface HugeAdapterOptions {
  docId: string;
  firstLines: string[];
  language: string;
  settings: EditorSettings;
  canLoadAll: boolean;
  size?: number;
  hugeInfo?: {
    progress?: number;
    lines?: number;
    scannedBytes?: number;
    totalLines?: number | null;
    charCount?: number;
    elapsedMs?: number;
    checkpointsCount?: number;
    indexed?: boolean;
  };
}

export interface HugeInfoUpdate {
  progress?: number;
  lines?: number;
  scannedBytes?: number;
  totalLines?: number;
  charCount?: number;
  longestLineBytes?: number;
  elapsedMs?: number;
  checkpointsCount?: number;
  indexed?: boolean;
  error?: string;
}

const PAD_LEFT = 18;
const PAD_RIGHT = 26;
const VIEW_BLOCK = 320;
const VIEW_LOOKBACK = 8;
const VIEW_AHEAD_SCROLL = 64;
const FRACTION_PX = 12_000_000;
const FIRST_COUNT = 80;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtBytes(n: number): string {
  if (!(n > 0)) return '0 B';
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n >= 100 * 1024 * 1024 ? 0 : 1)} MiB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KiB`;
  return `${Math.round(n)} B`;
}

function fmtInt(n: number): string {
  return Math.max(0, Math.round(n || 0)).toLocaleString('en-US');
}

/**
 * 极速模式（只读）适配器：全文不进渲染进程内存。
 * - 索引完成前：按字节比例（readFraction）浏览；
 * - 索引完成后：按稀疏索引（readViewport）读取视口块；
 * - 永远只渲染视口内的若干行，滚动/换字体重绘成本恒定。
 */
export class HugeAdapter {
  readonly kind = 'huge' as const;
  readonly docId: string;
  language: string;

  onRequestLoadAll?: () => void;
  onScrollState?: () => void;

  searchEnabled = true;

  private container: HTMLElement;
  private wrapEl!: HTMLDivElement;
  private barEl!: HTMLDivElement;
  private shell!: HTMLDivElement;
  private gutterEl!: HTMLDivElement;
  private gutterInner!: HTMLDivElement;
  private rowsViewport!: HTMLDivElement;
  private rowsEl!: HTMLDivElement;
  private overlayEl!: HTMLDivElement;
  private scrollerEl!: HTMLDivElement;
  private spacerEl!: HTMLDivElement;
  private badgeEl!: HTMLSpanElement;
  private progressEl!: HTMLSpanElement;
  private buttonEl!: HTMLButtonElement;

  private opt: EditorSettings;
  private size: number;
  private canLoadAll: boolean;
  private loadingAll = false;
  private destroyed = false;

  private indexed = false;
  private indexError = '';
  private progress = 0;
  private scannedBytes = 0;
  private estimatedLines = 0;
  private totalLines = 0;
  private charCount = 0;
  private elapsedMs = 0;
  private checkpointsCount = 0;

  private fractionScrolled = false;
  private pendingLine: number | null = null;
  private lastFraction = -1;

  private loadedStart = 0;
  private loadedLines: string[] = [];
  private pendingReq = false;
  private reqToken = 0;

  private scrollTop = 0;
  private scrollLeft = 0;
  private maxScrollX = 0;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cpCache = new Map<number, number>();
  private spaceW = 8;
  private letterPx = 0;
  private lineH = 32;
  private viewportW = 800;
  private viewportH = 500;
  private textW = 760;
  private gutterW = 68;
  private layout = new VirtualLayout();

  private rafId = 0;
  private resizeObs: ResizeObserver | null = null;
  private searchActive = false;

  constructor(container: HTMLElement, opts: HugeAdapterOptions) {
    this.container = container;
    this.docId = opts.docId;
    this.language = opts.language;
    this.opt = { ...DEFAULT_SETTINGS, ...opts.settings };
    this.size = Math.max(0, opts.size || 0);
    this.canLoadAll = !!opts.canLoadAll;
    this.loadedLines = (opts.firstLines || []).slice(0, FIRST_COUNT);
    this.loadedStart = 0;

    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;

    this._buildDom();
    this._applySettingsToDom();
    this._refreshMetrics();
    this._setFractionHeight();

    const hi = opts.hugeInfo;
    if (hi) {
      if (typeof hi.progress === 'number') this.progress = hi.progress;
      if (typeof hi.scannedBytes === 'number') this.scannedBytes = hi.scannedBytes;
      if (typeof hi.lines === 'number') this.estimatedLines = hi.lines;
      if (typeof hi.charCount === 'number') this.charCount = hi.charCount;
    }
    this._updateBanner();
    this.resize();

    if (hi && hi.indexed && hi.totalLines) {
      this.updateHugeInfo({ indexed: true, totalLines: hi.totalLines, charCount: hi.charCount, elapsedMs: hi.elapsedMs, checkpointsCount: hi.checkpointsCount });
    } else {
      this.schedulePaint();
    }
  }

  // ---------------- DOM ----------------

  private _buildDom(): void {
    const c = this.container;
    c.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'huge-wrap';
    wrap.innerHTML = `
      <div class="huge-bar" role="status">
        <span class="huge-badge">极速模式 · 只读</span>
        <span class="huge-progress"></span>
        <span class="huge-spacer"></span>
        <button class="huge-load-btn" type="button">载入完整编辑</button>
      </div>
      <div class="ed-shell huge-shell" tabindex="-1">
        <div class="ed-gutter"><div class="ed-gutter-inner"></div></div>
        <div class="ed-rows-viewport"><div class="ed-rows"></div></div>
        <div class="ed-overlay"></div>
        <div class="ed-scroller"><div class="ed-spacer"></div></div>
      </div>
    `;
    c.appendChild(wrap);
    this.wrapEl = wrap;
    this.barEl = wrap.querySelector('.huge-bar') as HTMLDivElement;
    this.badgeEl = wrap.querySelector('.huge-badge') as HTMLSpanElement;
    this.progressEl = wrap.querySelector('.huge-progress') as HTMLSpanElement;
    this.buttonEl = wrap.querySelector('.huge-load-btn') as HTMLButtonElement;
    this.shell = wrap.querySelector('.ed-shell') as HTMLDivElement;
    this.gutterEl = wrap.querySelector('.ed-gutter') as HTMLDivElement;
    this.gutterInner = wrap.querySelector('.ed-gutter-inner') as HTMLDivElement;
    this.rowsViewport = wrap.querySelector('.ed-rows-viewport') as HTMLDivElement;
    this.rowsEl = wrap.querySelector('.ed-rows') as HTMLDivElement;
    this.overlayEl = wrap.querySelector('.ed-overlay') as HTMLDivElement;
    this.scrollerEl = wrap.querySelector('.ed-scroller') as HTMLDivElement;
    this.spacerEl = wrap.querySelector('.ed-spacer') as HTMLDivElement;

    this.buttonEl.addEventListener('click', () => {
      if (!this.canLoadAll || this.loadingAll) return;
      this.onRequestLoadAll?.();
    });
    this.buttonEl.title = this.canLoadAll
      ? '把文件读入内存并切换到完整编辑（保留编码、换行与路径）'
      : '超过 128 MiB 的文件为保证不卡顿仅支持极速查看';

    this.scrollerEl.addEventListener('scroll', () => {
      this.scrollTop = this.scrollerEl.scrollTop;
      this._onScroll();
      this.schedulePaint();
      this.onScrollState?.();
    }, { passive: true });

    this.shell.addEventListener('wheel', (e) => {
      const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
      if (!dx || this.maxScrollX <= 0) return;
      e.preventDefault();
      this.scrollLeft = Math.max(0, Math.min(this.maxScrollX, this.scrollLeft + dx));
      this.schedulePaint();
    }, { passive: false });

    this.shell.addEventListener('pointerdown', () => this.focus());
    this.shell.addEventListener('keydown', (e) => {
      // 只读模式：仅允许 ctrl+a / ctrl+c 等由应用层处理，禁止任何可打印字符默认行为
      if (!e.ctrlKey && !e.metaKey && e.key.length === 1) e.preventDefault();
    });

    this.resizeObs = new ResizeObserver(() => {
      if (this.destroyed) return;
      this._queueResize();
    });
    this.resizeObs.observe(this.shell);
  }

  private _resizeQueued = false;
  private _queueResize(): void {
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
    this.shell.classList.toggle('no-gutter', !s.showLineNumbers);
  }

  private _refreshMetrics(): void {
    const s = this.opt;
    this.letterPx = s.letterSpacing * s.fontSize;
    this.lineH = Math.max(16, Math.round(s.fontSize * s.lineHeight));
    this.cpCache.clear();
    try {
      this.ctx.font = `${s.fontSize}px ${FONT_STACKS[s.fontFamily]}`;
    } catch {
      // 忽略不支持的字体简写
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
      const wide = (cp >= 0x2e80 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xff00 && cp <= 0xffef);
      raw = this.spaceW * (wide ? 2 : 1);
    }
    w = raw + (raw > 0 ? this.letterPx : 0);
    this.cpCache.set(cp, w);
    return w;
  }

  // ---------------- 尺寸与滚动几何 ----------------

  private _updateGutterWidth(): void {
    if (!this.opt.showLineNumbers) {
      this.gutterW = 0;
    } else {
      const digits = this.indexed ? Math.max(3, String(Math.max(1, this.totalLines)).length) : 4;
      this.gutterW = Math.round(Math.max(52, Math.min(112, digits * this.spaceW + 34)));
    }
    this.shell.style.setProperty('--gutter-w', `${this.gutterW}px`);
    this.shell.classList.toggle('no-gutter', this.gutterW === 0);
  }

  private _setFractionHeight(): void {
    this.spacerEl.style.height = `${FRACTION_PX}px`;
  }

  private _totalHeight(): number {
    if (this.indexed) return Math.max(1, this.totalLines) * this.lineH;
    return FRACTION_PX;
  }

  private _visibleRowCount(): number {
    return Math.max(1, Math.ceil(this.viewportH / this.lineH) + 1);
  }

  resize(): void {
    if (this.destroyed) return;
    const vw = this.scrollerEl.clientWidth || this.shell.clientWidth || 800;
    const vh = this.scrollerEl.clientHeight || this.shell.clientHeight || 500;
    this.viewportW = Math.max(100, vw);
    this.viewportH = Math.max(80, vh);
    this.textW = Math.max(120, this.viewportW - PAD_LEFT - PAD_RIGHT);
    this._updateGutterWidth();
    this._rebuildMeasure();
    if (this.indexed) {
      const maxScroll = Math.max(0, this._totalHeight() - this.viewportH);
      if (this.scrollTop > maxScroll) {
        this.scrollTop = maxScroll;
        this.scrollerEl.scrollTop = maxScroll;
      }
      this._ensureBlockForTop();
    } else {
      // 保持比例位置
      const f = this._currentFraction();
      if (f > 0) {
        this.scrollTop = f * Math.max(0, FRACTION_PX - this.viewportH);
        this.scrollerEl.scrollTop = this.scrollTop;
      }
    }
    this.schedulePaint(true);
  }

  private _rebuildMeasure(): void {
    this.layout.rebuild(this.loadedLines, this.textW, false, this.opt.tabSize || 4, this.spaceW);
    this._measureMaxScroll();
  }

  private _measureMaxScroll(): void {
    // 只对显示列宽最大的几条候选行做像素测量，避免每读入一块就把几百行逐字量一遍
    const top: Array<{ idx: number; cols: number }> = [];
    for (let i = 0; i < this.loadedLines.length; i++) {
      const line = this.loadedLines[i];
      if (!line) continue;
      const cols = displayCols(line, 0, line.length, this.opt.tabSize || 4);
      if (top.length < 3) {
        top.push({ idx: i, cols });
        top.sort((a, b) => b.cols - a.cols);
      } else if (cols > top[2].cols) {
        top[2] = { idx: i, cols };
        top.sort((a, b) => b.cols - a.cols);
      }
    }
    let maxW = 0;
    for (let t = 0; t < top.length; t++) {
      const line = this.loadedLines[top[t].idx];
      const w = this.layout.widthBetween(line, 0, line.length) + PAD_LEFT + PAD_RIGHT;
      if (w > maxW) maxW = w;
    }
    this.maxScrollX = Math.max(0, maxW - this.viewportW + 10);
    if (this.scrollLeft > this.maxScrollX) this.scrollLeft = this.maxScrollX;
  }

  private _currentFraction(): number {
    const range = Math.max(1, FRACTION_PX - this.viewportH);
    return Math.max(0, Math.min(1, this.scrollTop / range));
  }

  // ---------------- 数据请求 ----------------

  private _onScroll(): void {
    if (this.indexed) {
      this._ensureBlockForTop();
    } else {
      this.fractionScrolled = this.scrollTop > 0;
      if (this.fractionScrolled) this._requestFraction();
    }
  }

  private _ensureBlockForTop(): void {
    if (!this.indexed || this.destroyed || this.pendingReq) return;
    const topRow = Math.max(0, Math.min(Math.max(0, this.totalLines - 1), Math.floor(this.scrollTop / Math.max(1, this.lineH))));
    const loadedEnd = this.loadedStart + this.loadedLines.length;
    const visible = this._visibleRowCount();
    const needMoreAhead = loadedEnd < this.totalLines && topRow + visible + VIEW_AHEAD_SCROLL >= loadedEnd;
    const uncovered = this.loadedLines.length === 0 || topRow < this.loadedStart || needMoreAhead;
    if (uncovered) this._requestViewBlock(topRow);
  }

  private _requestViewBlock(topRow: number): void {
    if (!this.indexed || this.destroyed) return;
    const token = ++this.reqToken;
    this.pendingReq = true;
    const start = Math.max(0, Math.min(Math.max(0, this.totalLines - 1), topRow - VIEW_LOOKBACK));
    window.cj.doc.readViewport(this.docId, start, VIEW_BLOCK).then((res: any) => {
      if (this.destroyed || token !== this.reqToken) return;
      this.pendingReq = false;
      if (!res || !Array.isArray(res.lines)) return;
      const gotStart = typeof res.startLine === 'number' ? res.startLine : start;
      // 快速拖动滚动条时，过期请求直接丢弃，改为按当前落点重新取块，避免先闪一帧旧内容
      const curTop = Math.max(0, Math.min(Math.max(0, this.totalLines - 1), Math.floor(this.scrollTop / Math.max(1, this.lineH))));
      const visible = this._visibleRowCount();
      const curEnd = Math.min(this.totalLines, curTop + visible);
      if (curTop < gotStart || curEnd > gotStart + res.lines.length) {
        this._requestViewBlock(curTop);
        return;
      }
      this.loadedStart = gotStart;
      this.loadedLines = res.lines;
      this._rebuildMeasure();
      // 请求返回期间用户可能又滚走了：再检查一次
      this._ensureBlockForTop();
      this.paint();
    }).catch((err: any) => {
      if (this.destroyed || token !== this.reqToken) return;
      this.pendingReq = false;
      this.indexError = (err && err.message) || '读取视口失败';
      this._updateBanner();
    });
  }

  private _requestFraction(): void {
    if (this.indexed || this.destroyed || this.pendingReq) return;
    const f = this._currentFraction();
    if (Math.abs(f - this.lastFraction) < 0.00002) return;
    this.lastFraction = f;
    const token = ++this.reqToken;
    this.pendingReq = true;
    window.cj.doc.readFraction(this.docId, f, FIRST_COUNT).then((res: any) => {
      if (this.destroyed || token !== this.reqToken) return;
      this.pendingReq = false;
      if (this.indexed) return;
      if (res && Array.isArray(res.lines)) {
        this.loadedStart = 0;
        this.loadedLines = res.lines;
        this._rebuildMeasure();
        this.schedulePaint(true);
      }
      // 请求期间可能又滚动：若等待期间位置又有变化，再请求一次
      if (!this.indexed && Math.abs(this._currentFraction() - this.lastFraction) >= 0.00002) {
        this.pendingReq = false;
        this._requestFraction();
      }
    }).catch((err: any) => {
      if (this.destroyed || token !== this.reqToken) return;
      this.pendingReq = false;
      this.indexError = (err && err.message) || '按比例读取失败';
      this._updateBanner();
    });
  }

  // ---------------- 公开接口 ----------------

  updateHugeInfo(info: HugeInfoUpdate | null | undefined): void {
    if (!info || this.destroyed) return;
    if (info.error) {
      this.indexError = String(info.error);
      this._updateBanner();
      return;
    }
    const isDone = info.indexed === true || (typeof info.totalLines === 'number' && info.totalLines > 0 && (info.elapsedMs != null || info.checkpointsCount != null || info.charCount != null));
    if (isDone) {
      if (this.indexed) return;
      this.progress = 1;
      this.indexed = true;
      this.indexError = '';
      this.totalLines = Math.max(1, Math.floor(Number(info.totalLines) || 1));
      if (typeof info.charCount === 'number') this.charCount = info.charCount;
      if (typeof info.elapsedMs === 'number') this.elapsedMs = info.elapsedMs;
      if (typeof info.checkpointsCount === 'number') this.checkpointsCount = info.checkpointsCount;
      if (typeof info.longestLineBytes === 'number') { /* 留作状态栏统计，本适配器不直接使用 */ }

      // 计算应落到的精确行
      let targetLine = 0;
      if (this.pendingLine != null) targetLine = this.pendingLine;
      else if (this.fractionScrolled) targetLine = Math.round(this._currentFraction() * (this.totalLines - 1));
      targetLine = Math.max(0, Math.min(this.totalLines - 1, targetLine));
      this.pendingLine = null;
      this.lastFraction = -1;

      this.scrollLeft = 0;
      this.scrollTop = targetLine * this.lineH;
      this.spacerEl.style.height = `${Math.max(1, this.totalLines) * this.lineH}px`;
      this._updateGutterWidth();

      if (targetLine === 0 && this.loadedStart === 0 && this.loadedLines.length > 0) {
        // 已经持有首屏 80 行，直接沿用，避免白色闪烁
        this.scrollerEl.scrollTop = 0;
        this._rebuildMeasure();
        // 首屏 80 行先留着显示，同时后台预取更大一块（320 行），快速起滚时无需等第一次 IPC
        this.reqToken++;
        this.pendingReq = false;
        this._requestViewBlock(0);
      } else {
        this.loadedStart = targetLine;
        this.loadedLines = [];
        this.scrollerEl.scrollTop = this.scrollTop;
        this._rebuildMeasure();
        this.reqToken++;
        this.pendingReq = false;
        this._requestViewBlock(targetLine);
      }
      this._updateBanner();
      this.schedulePaint(true);
      return;
    }
    // 进度更新
    if (this.indexed) return;
    if (typeof info.progress === 'number') this.progress = Math.max(0, Math.min(1, info.progress));
    if (typeof info.scannedBytes === 'number') this.scannedBytes = info.scannedBytes;
    if (typeof info.lines === 'number') this.estimatedLines = info.lines;
    this._updateBanner();
  }

  setLoadingAll(flag: boolean): void {
    this.loadingAll = !!flag;
    this._updateBanner();
  }

  scrollToLine(line: number): void {
    const l = Math.max(0, Math.floor(Number(line) || 0));
    if (!this.indexed) {
      this.pendingLine = l;
      return;
    }
    const target = Math.max(0, Math.min(this.totalLines - 1, l));
    this.scrollTop = target * this.lineH;
    this.scrollerEl.scrollTop = this.scrollTop;
    this.scrollLeft = 0;
    this._ensureBlockForTop();
    this.schedulePaint();
  }

  getScrollFraction(): number {
    if (!this.indexed) return this._currentFraction();
    const max = Math.max(1, this._totalHeight() - this.viewportH);
    return Math.max(0, Math.min(1, this.scrollTop / max));
  }

  getApproxTopLine(): number {
    if (!this.indexed) return 0;
    return Math.max(0, Math.min(Math.max(0, this.totalLines - 1), Math.floor(this.scrollTop / Math.max(1, this.lineH))));
  }

  getVisibleText(): string {
    const n = this._visibleRowCount();
    if (!this.indexed) {
      return this.loadedLines.slice(0, n).join('\n');
    }
    const top = Math.max(0, Math.floor(this.scrollTop / Math.max(1, this.lineH)));
    const from = Math.max(0, top - this.loadedStart);
    if (top < this.loadedStart || from >= this.loadedLines.length) return '';
    const slice: string[] = [];
    for (let i = from; i < Math.min(this.loadedLines.length, from + n); i++) slice.push(this.loadedLines[i]);
    return slice.join('\n');
  }

  setSearchActive(flag: boolean): void {
    this.searchActive = !!flag;
    this.wrapEl.classList.toggle('is-searching', this.searchActive);
  }

  updateSettings(patch: Partial<EditorSettings>): void {
    if (this.destroyed) return;
    const prev = this.opt;
    this.opt = { ...this.opt, ...patch };
    const metricsChanged = prev.fontSize !== this.opt.fontSize || prev.fontFamily !== this.opt.fontFamily || prev.lineHeight !== this.opt.lineHeight || prev.letterSpacing !== this.opt.letterSpacing || prev.showLineNumbers !== this.opt.showLineNumbers || prev.tabSize !== this.opt.tabSize;
    const oldLineH = this.lineH;
    this._applySettingsToDom();
    if (!metricsChanged) {
      this.schedulePaint(true);
      return;
    }
    if (this.indexed) {
      const topLine = Math.floor(this.scrollTop / Math.max(1, oldLineH));
      this._refreshMetrics();
      this.scrollTop = Math.min(Math.max(0, this.totalLines * this.lineH - this.viewportH), topLine * this.lineH);
      this.scrollerEl.scrollTop = this.scrollTop;
      this._updateGutterWidth();
      if (this.indexed && this.loadedLines.length) this.loadedStart = Math.max(0, Math.min(this.loadedStart, Math.max(0, this.totalLines - 1)));
      this._ensureBlockForTop();
    } else {
      const f = this._currentFraction();
      this._refreshMetrics();
      this.scrollTop = f * Math.max(0, FRACTION_PX - this.viewportH);
      this.scrollerEl.scrollTop = this.scrollTop;
    }
    this._rebuildMeasure();
    this.schedulePaint(true);
  }

  focus(): void {
    try { this.shell.focus({ preventScroll: true }); } catch { /* ignore */ }
  }

  // ---------------- 渲染 ----------------

  schedulePaint(_rowsDirty = false): void {
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      if (!this.destroyed) this.paint();
    });
  }

  paint(): void {
    if (this.destroyed) return;
    const lineH = this.lineH;
    if (!this.indexed) {
      // 按比例浏览：请求回来的行块贴顶显示
      const rowsHtml: string[] = [];
      const n = Math.min(this.loadedLines.length, Math.ceil(this.viewportH / lineH) + 2);
      for (let i = 0; i < n; i++) {
        const seg = this.loadedLines[i] || '';
        rowsHtml.push(`<div class="ed-row" style="top:${i * lineH}px;height:${lineH}px;line-height:${lineH}px;padding-left:${PAD_LEFT}px;padding-right:${PAD_RIGHT}px">${seg.length ? esc(seg) : '&#8203;'}</div>`);
      }
      this.rowsEl.innerHTML = rowsHtml.join('');
      this.rowsEl.style.transform = `translate3d(${-this.scrollLeft}px, 0, 0)`;
      const gut: string[] = [];
      if (this.gutterW > 0) {
        for (let i = 0; i < n; i++) {
          gut.push(`<div class="ed-gutter-row is-dot" style="top:${i * lineH}px;height:${lineH}px;line-height:${lineH}px">·</div>`);
        }
      }
      this.gutterInner.innerHTML = gut.join('');
      this.overlayEl.innerHTML = '';
      return;
    }

    const firstVisible = Math.max(0, Math.floor(this.scrollTop / lineH));
    const lastVisible = Math.min(Math.max(0, this.totalLines - 1), Math.ceil((this.scrollTop + this.viewportH) / lineH));
    const loadedEnd = this.loadedStart + this.loadedLines.length;
    const rowHtml: string[] = [];
    for (let i = 0; i < this.loadedLines.length; i++) {
      const globalRow = this.loadedStart + i;
      if (globalRow < firstVisible - 2 || globalRow > lastVisible + 2) continue;
      const seg = this.loadedLines[i] || '';
      rowHtml.push(`<div class="ed-row" data-line="${globalRow + 1}" style="top:${i * lineH}px;height:${lineH}px;line-height:${lineH}px;padding-left:${PAD_LEFT}px;padding-right:${PAD_RIGHT}px">${seg.length ? esc(seg) : '&#8203;'}</div>`);
    }
    this.rowsEl.innerHTML = rowHtml.join('');
    this.rowsEl.style.transform = `translate3d(${-this.scrollLeft}px, ${this.loadedStart * lineH - this.scrollTop}px, 0)`;

    const gut: string[] = [];
    if (this.gutterW > 0) {
      for (let g = firstVisible; g <= lastVisible; g++) {
        if (g < this.loadedStart || g >= loadedEnd) continue;
        const y = g * lineH - this.scrollTop;
        gut.push(`<div class="ed-gutter-row" style="top:${y}px;height:${lineH}px;line-height:${lineH}px">${g + 1}</div>`);
      }
    }
    this.gutterInner.innerHTML = gut.join('');
    this.overlayEl.innerHTML = '';

    // 如果可见区超出已加载块且当前没有请求在途，补发请求
    if (!this.pendingReq && this.loadedLines.length > 0) {
      const visible = this._visibleRowCount();
      if (firstVisible < this.loadedStart || (loadedEnd < this.totalLines && firstVisible + visible + VIEW_AHEAD_SCROLL >= loadedEnd)) {
        this._ensureBlockForTop();
      }
    }
  }

  private _updateBanner(): void {
    if (!this.badgeEl) return;
    if (this.indexed) {
      const ms = this.elapsedMs;
      const time = ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
      this.progressEl.textContent = `索引完成 · 共 ${fmtInt(this.totalLines)} 行 · ${time}${this.charCount ? ` · 约 ${fmtInt(this.charCount)} 字符` : ''}`;
      this.badgeEl.textContent = '极速模式 · 已索引';
      this.wrapEl.classList.add('is-indexed');
    } else if (this.indexError) {
      this.progressEl.textContent = `${this.indexError}（仍可按比例浏览）`;
      this.badgeEl.textContent = '极速模式 · 只读';
    } else {
      const pct = Math.round(this.progress * 100);
      const scanned = this.scannedBytes > 0 ? ` · 已扫描 ${fmtBytes(this.scannedBytes)} / ${fmtBytes(this.size)}` : '';
      const est = this.estimatedLines > 0 ? ` · 已定位约 ${fmtInt(this.estimatedLines)} 行` : '';
      this.progressEl.textContent = `正在建立行索引 ${pct}%${scanned}${est}`;
      this.badgeEl.textContent = '极速模式 · 只读';
      this.wrapEl.classList.remove('is-indexed');
    }
    if (this.loadingAll) {
      this.buttonEl.textContent = '正在载入…';
      this.buttonEl.disabled = true;
    } else {
      this.buttonEl.textContent = '载入完整编辑';
      this.buttonEl.disabled = !this.canLoadAll;
    }
    this.buttonEl.classList.toggle('is-disabled', !this.canLoadAll);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.reqToken++;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.resizeObs) this.resizeObs.disconnect();
    setCharMeasurer(null);
    this.container.innerHTML = '';
  }
}