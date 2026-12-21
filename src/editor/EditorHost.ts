import type { EditorSettings, Pos, SearchMatch, Settings } from '../core/types';
import type { DocTab } from '../core/tab';
import { editorSettingsFrom } from '../core/settings';
import { VirtualEditor } from './VirtualEditor';
import { HugeAdapter } from './HugeAdapter';

export interface EditorHostCallbacks {
  onEdit?: (tab: DocTab, source: 'edit' | 'undo' | 'redo' | 'bulk') => void;
  onCursor?: (tab: DocTab) => void;
  onFocusChange?: (focused: boolean) => void;
  onCopy?: (tab: DocTab, text: string, isLine: boolean) => void;
  onRequestLoadAll?: (tab: DocTab) => void;
  onScroll?: (tab: DocTab) => void;
}

export function editorSettingsOf(settings: Settings, focusDim = false): EditorSettings {
  return { ...editorSettingsFrom(settings), focusDim };
}

/**
 * 编辑器宿主：负责在「完整编辑（VirtualEditor）」与「极速只读（HugeAdapter）」
 * 两种舞台之间切换，并把编辑器事件翻译成带 DocTab 的回调。
 */
export class EditorHost {
  private container: HTMLElement;
  private active: VirtualEditor | HugeAdapter | null = null;
  private currentTab: DocTab | null = null;
  private callbacks: EditorHostCallbacks = {};
  private lastEditorSettings: EditorSettings | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.container.classList.add('editor-mount');
  }

  setCallbacks(cb: EditorHostCallbacks): void {
    this.callbacks = cb;
  }

  get editor(): VirtualEditor | HugeAdapter | null {
    return this.active;
  }

  get fullEditor(): VirtualEditor | null {
    return this.active instanceof VirtualEditor ? this.active : null;
  }

  get hugeAdapter(): HugeAdapter | null {
    return this.active instanceof HugeAdapter ? this.active : null;
  }

  get tab(): DocTab | null {
    return this.currentTab;
  }

  get kind(): 'full' | 'huge' | null {
    if (!this.active) return null;
    return this.active.kind;
  }

  mount(tab: DocTab, settings: Settings, focusDim = false): VirtualEditor | HugeAdapter | null {
    this.unmount();
    const es = editorSettingsOf(settings, focusDim);
    this.lastEditorSettings = es;
    this.currentTab = tab;

    if (tab.mode === 'full' && tab.model) {
      // 把换行偏好挂在模型上，供重新挂载时在首帧布局前读取
      (tab.model as any).__cjWrap = tab.wrap;
      const ved = new VirtualEditor({
        model: tab.model,
        container: this.container,
        settings: es,
        language: tab.language,
        initialState: { cursor: tab.cursor, anchor: tab.anchor, scrollRow: tab.scrollTopRow },
      });
      if ((tab.model as any).__cjWrap !== tab.wrap) ved.setWrapPreference(tab.wrap);

      ved.onChange = (source) => {
        if (this.currentTab !== tab || this.active !== ved) return;
        tab.cursor = { ...ved.cursor };
        tab.anchor = ved.anchor ? { ...ved.anchor } : null;
        tab.scrollTopRow = ved.getScrollRow();
        this.callbacks.onEdit?.(tab, source);
      };
      ved.onCursor = () => {
        if (this.currentTab !== tab || this.active !== ved) return;
        tab.cursor = { ...ved.cursor };
        tab.anchor = ved.anchor ? { ...ved.anchor } : null;
        this.callbacks.onCursor?.(tab);
      };
      ved.onScroll = () => {
        if (this.currentTab !== tab || this.active !== ved) return;
        tab.scrollTopRow = ved.getScrollRow();
        this.callbacks.onScroll?.(tab);
      };
      ved.onFocusChange = (focused) => {
        if (this.active !== ved) return;
        this.callbacks.onFocusChange?.(focused);
      };
      ved.onCopy = (text, isLine) => {
        if (this.active !== ved) return;
        this.callbacks.onCopy?.(tab, text, isLine);
      };
      this.active = ved;
      return ved;
    }

    if (tab.mode === 'huge') {
      const adapter = new HugeAdapter(this.container, {
        docId: tab.docId,
        firstLines: tab.hugeFirstLines,
        language: tab.language,
        settings: es,
        canLoadAll: tab.canLoadAll,
        size: tab.size,
        hugeInfo: {
          progress: tab.hugeProgress,
          lines: tab.hugeEstLines,
          scannedBytes: tab.hugeScannedBytes,
          indexed: tab.hugeIndexed,
          totalLines: tab.hugeTotalLines || null,
          charCount: tab.hugeCharCount,
          elapsedMs: tab.hugeElapsedMs,
          checkpointsCount: tab.hugeCheckpoints,
        },
      });
      adapter.onRequestLoadAll = () => {
        if (this.active !== adapter || this.currentTab !== tab) return;
        this.callbacks.onRequestLoadAll?.(tab);
      };
      adapter.onScrollState = () => {
        if (this.active !== adapter || this.currentTab !== tab) return;
        tab.scrollTopRow = adapter.getApproxTopLine();
        this.callbacks.onScroll?.(tab);
      };
      this.active = adapter;
      return adapter;
    }

    return null;
  }

  unmount(): void {
    if (this.active) {
      try { this.active.destroy(); } catch { /* ignore */ }
      this.active = null;
    }
    this.currentTab = null;
    this.container.innerHTML = '';
  }

  /** 设置变化时热更新当前编辑器（字体/主题排版等），保持类型不变。 */
  updateSettings(settings: Settings, focusDim = false): void {
    const es = editorSettingsOf(settings, focusDim);
    this.lastEditorSettings = es;
    if (this.active instanceof VirtualEditor) {
      this.active.updateSettings(es, this.currentTab?.language);
    } else if (this.active instanceof HugeAdapter) {
      this.active.updateSettings(es);
    }
  }

  setLanguage(language: string): void {
    if (this.currentTab) this.currentTab.language = language;
    if (this.active instanceof VirtualEditor) this.active.setLanguage(language);
    else if (this.active instanceof HugeAdapter) this.active.language = language;
  }

  /** 更新极速模式的索引进度/完成/错误，并同步触发重绘。 */
  updateHugeInfo(payload: {
    progress?: number; lines?: number; scannedBytes?: number;
    totalLines?: number; charCount?: number; elapsedMs?: number; checkpointsCount?: number;
    indexed?: boolean; error?: string;
  }): void {
    const tab = this.currentTab;
    if (!tab || tab.mode !== 'huge') return;
    if (payload.error) {
      tab.hugeError = String(payload.error);
    } else if (payload.indexed) {
      tab.hugeIndexed = true;
      tab.hugeProgress = 1;
      if (typeof payload.totalLines === 'number') tab.hugeTotalLines = Math.max(1, payload.totalLines);
      if (typeof payload.charCount === 'number') tab.hugeCharCount = payload.charCount;
      if (typeof payload.elapsedMs === 'number') tab.hugeElapsedMs = payload.elapsedMs;
      if (typeof payload.checkpointsCount === 'number') tab.hugeCheckpoints = payload.checkpointsCount;
    } else {
      if (typeof payload.progress === 'number') tab.hugeProgress = payload.progress;
      if (typeof payload.lines === 'number') tab.hugeEstLines = payload.lines;
      if (typeof payload.scannedBytes === 'number') tab.hugeScannedBytes = payload.scannedBytes;
    }
    if (this.active instanceof HugeAdapter) this.active.updateHugeInfo(payload);
  }

  setHugeLoading(tab: DocTab, flag: boolean): void {
    if (this.currentTab === tab && this.active instanceof HugeAdapter) this.active.setLoadingAll(flag);
  }

  setSearch(matches: SearchMatch[], currentIndex: number): void {
    if (this.active instanceof VirtualEditor) this.active.setSearch(matches, currentIndex);
    else if (this.active instanceof HugeAdapter) this.active.setSearchActive(matches.length > 0);
  }

  setFocusDim(focusDim: boolean, settings: Settings): void {
    if (this.active instanceof VirtualEditor) {
      this.lastEditorSettings = editorSettingsOf(settings, focusDim);
      this.active.updateSettings(this.lastEditorSettings, this.currentTab?.language);
    }
  }

  toggleWrap(): boolean | null {
    const ed = this.fullEditor;
    if (!ed) return null;
    const next = !ed.getWrapPreference();
    ed.setWrapPreference(next);
    if (this.currentTab) this.currentTab.wrap = next;
    return next;
  }

  captureViewState(): void {
    const tab = this.currentTab;
    const ed = this.active;
    if (!tab || !ed) return;
    if (ed instanceof VirtualEditor) {
      tab.cursor = { ...ed.cursor };
      tab.anchor = ed.anchor ? { ...ed.anchor } : null;
      tab.scrollTopRow = ed.getScrollRow();
    } else {
      tab.scrollTopRow = ed.getApproxTopLine();
    }
  }

  focus(): void {
    this.active?.focus();
  }

  blur(): void {
    if (this.active instanceof VirtualEditor) this.active.blur();
  }

  resize(): void {
    if (this.active instanceof VirtualEditor) this.active.resize();
    else if (this.active instanceof HugeAdapter) this.active.resize();
  }

  /** 获取完整编辑器中的选中文本；极速模式返回当前可见行文本。 */
  getSelectionText(): string {
    if (this.active instanceof VirtualEditor) {
      const sel = this.active.getSelectedText();
      return sel || this.active.model.lineAt(this.active.cursor.line);
    }
    if (this.active instanceof HugeAdapter) return this.active.getVisibleText();
    return '';
  }

  revealPos(pos: Pos, center = false): void {
    if (this.active instanceof VirtualEditor) this.active.revealPos(pos, center);
  }

  scrollToLine(line: number): void {
    if (this.active instanceof VirtualEditor) this.active.gotoLine(line);
    else if (this.active instanceof HugeAdapter) this.active.scrollToLine(line);
  }
}