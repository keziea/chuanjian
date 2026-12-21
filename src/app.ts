import type {
  Bootstrap, EncodingId, Eol, FindState, OpenedDoc, Pos, RecentItem, SearchMatch,
  SearchOptions, Session, SessionTab, Settings, ThemeId, WritingStats,
} from './core/types';
import type { DocTab } from './core/tab';
import type { PreviewResult, HtmlPreviewTheme } from './core/previewers';
import type { OutlineItem } from './core/outline';
import type { Command } from './core/commands';
import type { PaletteItem } from './ui/palette';
import type { PopoverState } from './ui/popovers';
import type { ConfirmState, ConfirmButton } from './ui/modals';
import type { PreviewCache } from './ui/preview';

import {
  APP_NAME, APP_SLOGAN, APP_VERSION, EDITABLE_LIMIT, HUGE_FIRST_LINES, HUGE_THRESHOLD,
  MAX_HIGHLIGHT_LINE, MAX_PREVIEW_CHARS, MAX_SEARCH_HIGHLIGHT, MAX_SEARCH_RESULTS,
} from './core/constants';
import { DEFAULT_SETTINGS, normalizeSettings, applyCssSettings } from './core/settings';
import {
  ENCODING_LIST, ENCODING_NAMES, defaultWrapFor, detectLanguage, getLang, previewKind, supportsOutline, supportsPreview,
} from './core/languages';
import { TextModel } from './core/textModel';
import { wrapAllowed } from './core/layout';
import { analyzeText, fmtCount } from './core/wordCount';
import { TOOL_FUNCTIONS, insertDateTime } from './core/textTools';
import { extractOutline } from './core/outline';
import { renderPreview } from './core/previewers';
import { THEMES, THEME_MAP } from './core/themes';
import { buildCommands, fuzzyMatch } from './core/commands';
import { handleGlobalKeydown } from './core/shortcuts';
import { searchEngine } from './core/searchEngine';
import { newTabId, formatSize } from './core/tab';

import { EditorHost } from './editor/EditorHost';
import { VirtualEditor } from './editor/VirtualEditor';

import { esc, baseName, dirOf, fmtClock, fmtDuration, shortPath, todayKey, clamp } from './ui/dom';
import { renderTitleBar } from './ui/titleBar';
import { renderToolbar } from './ui/toolbar';
import { renderSidebar, renderWritingCard } from './ui/sidebar';
import { renderWelcome } from './ui/welcome';
import { renderPaperHeader } from './ui/editorPane';
import { renderStatusBar, type StatusSnapshot } from './ui/statusBar';
import { renderFindBar, updateFindBar } from './ui/findBar';
import { renderPreviewPane, updatePreviewBody, renderPreviewResult, bindPreviewResizer } from './ui/preview';
import { renderPalette, updatePaletteList, syncPaletteActive } from './ui/palette';
import { renderPopover } from './ui/popovers';
import { renderModal, renderGotoLine } from './ui/modals';
import { showToast } from './ui/toast';
import { icon, brandMark } from './ui/icons';

type ModalState =
  | { type: 'settings' }
  | { type: 'shortcuts' }
  | { type: 'about' }
  | { type: 'confirm'; confirm: ConfirmState };

interface GotoState {
  value: string;
  rangeText: string;
  error: string;
  hint: string;
  canConfirm: boolean;
  tabId: string;
}

interface OpenOptions {
  encoding?: EncodingId;
  forceNew?: boolean;
  replaceTabId?: string;
  preserveView?: { cursor?: Pos; anchor?: Pos | null; scrollTopRow?: number; wrap?: boolean };
  activate?: boolean;
  focus?: boolean;
}

interface Metrics { version: number; words: number; lines: number; chars: number; }

interface HugeEvent { kind: 'progress' | 'done'; docId: string; payload: any; }

const TAB_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const WORD_STATS_LIMIT = 6_000_000; // 超过此字符量的全文编辑稿不做实时字数分析，状态栏显示「—」

function samePath(a: string, b: string): boolean {
  return a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();
}

function byteSize(text: string): number {
  try { return new TextEncoder().encode(text).length; } catch { return text.length * 3; }
}

function errText(err: any): string {
  if (!err) return '未知错误';
  const msg = err.message || String(err);
  // Electron IPC 会把主进程错误包成 "Error invoking remote method '…': Error: 实际消息"
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
}

function defaultFindState(): FindState {
  return {
    open: false, replaceOpen: false, query: '', replacement: '',
    options: { regex: false, caseSensitive: false, wholeWord: false },
    matches: [], current: -1, totalFound: 0, truncated: false,
    error: '', searching: false, progressText: '',
  };
}

export class App {
  readonly root: HTMLElement;
  readonly shell: HTMLElement;
  readonly version = APP_VERSION;
  readonly host: EditorHost;

  /* ---------- 全局状态（界面模块直接读取） ---------- */
  settings: Settings = { ...DEFAULT_SETTINGS };
  tabs: DocTab[] = [];
  activeId: string | null = null;
  recents: RecentItem[] = [];
  stats: WritingStats = { date: todayKey(), words: 0, goal: 2000 };
  outline: OutlineItem[] = [];

  sidebarTab: 'files' | 'outline' = 'files';
  sidebarCollapsed = false;
  previewRatio = 0.44;
  previewCache: PreviewCache | null = null;
  focusMode = false;
  isMaximized = false;

  find: FindState = defaultFindState();
  overlay: 'palette' | 'quickopen' | null = null;
  overlayQuery = '';
  overlayIndex = 0;
  overlayItems: PaletteItem[] = [];
  modal: ModalState | null = null;
  settingsSection = 'appearance';
  popover: PopoverState | null = null;
  gotoState: GotoState | null = null;

  statusMessage = '';
  saveFailed = false;
  savedAt: number | null = null;

  /* ---------- 私有状态 ---------- */
  private commands: Command[] = [];
  private commandIndex = new Map<string, Command>();

  private titlebarHost!: HTMLElement;
  private toolbarHost!: HTMLElement;
  private sidebarHost!: HTMLElement;
  private statusbarHost!: HTMLElement;
  private paperHeadHost!: HTMLElement;
  private findbarHost!: HTMLElement;
  private welcomeHost!: HTMLElement;
  private previewHost!: HTMLElement;
  private overlayRoot!: HTMLElement;
  private popoverRoot!: HTMLElement;
  private editorStage!: HTMLElement;
  private editorCard!: HTMLElement;
  private editorMount!: HTMLElement;
  private dropOverlay!: HTMLElement;

  private statusRaf = 0;
  private titleRaf = 0;

  private previewTimer: number | null = null;
  private previewCacheTabId: string | null = null;
  private previewUpdateTimer: number | null = null;

  private outlineTimer: number | null = null;

  private metricsCache = new Map<string, Metrics>();
  private tabBaseWords = new Map<string, number>();
  private lastEditAt = new Map<string, number>();
  private lastDraftAt = new Map<string, number>();
  private statsWordTimer: number | null = null;
  private statsSaveTimer: number | null = null;

  private findSeq = 0;
  private findTimer: number | null = null;
  private lastFindKey = '';
  private hugeJobSeq = 0;
  private activeHugeJob: { jobId: string; docId: string; tabId: string } | null = null;

  private sessionTimer: number | null = null;
  private settingsSaveTimer: number | null = null;
  private hostSettingsTimer: number | null = null;
  private draftBusy = false;
  private closingForced = false;
  private dragDepth = 0;

  private focusStartedAt = Date.now();
  private focusInterval: number | null = null;
  private draftInterval: number | null = null;
  private pendingHugeEvents: HugeEvent[] = [];
  private unsubs: Array<() => void> = [];

  private paletteReturnFocus: HTMLElement | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    root.classList.add('cj-root');
    root.innerHTML = `
      <div class="app-shell" id="app-shell">
        <div id="titlebar-host"></div>
        <div id="toolbar-host"></div>
        <div class="main-area" id="main-area">
          <div id="sidebar-host"></div>
          <section class="editor-stage" id="editor-stage" aria-label="编辑与预览">
            <div class="editor-card" id="editor-card">
              <div id="paper-head-host"></div>
              <div class="editor-mount" id="editor-mount"></div>
              <div id="findbar-host"></div>
              <div id="welcome-host"></div>
              <button class="focus-exit" type="button" data-action="view.focusMode" title="退出专注模式 (Esc)">${icon('focus', 15)}<span>退出专注</span><kbd>Esc</kbd></button>
            </div>
            <div class="preview-resizer" id="preview-resizer" title="拖动调整宽度，双击恢复默认" role="separator" aria-orientation="vertical"></div>
            <div id="preview-host"></div>
          </section>
        </div>
        <div id="statusbar-host"></div>
      </div>
      <div id="overlay-root"></div>
      <div id="popover-root"></div>
      <div class="drop-overlay" id="drop-overlay" aria-hidden="true">
        <div class="drop-card">
          <div class="drop-ico">${icon('folderOpen', 30)}</div>
          <b>松开以打开</b>
          <span>TXT、Markdown、JSON、HTML、CSV 等文本文件</span>
        </div>
      </div>`;

    this.shell = root.querySelector('#app-shell') as HTMLElement;
    this.titlebarHost = root.querySelector('#titlebar-host') as HTMLElement;
    this.toolbarHost = root.querySelector('#toolbar-host') as HTMLElement;
    this.sidebarHost = root.querySelector('#sidebar-host') as HTMLElement;
    this.statusbarHost = root.querySelector('#statusbar-host') as HTMLElement;
    this.paperHeadHost = root.querySelector('#paper-head-host') as HTMLElement;
    this.findbarHost = root.querySelector('#findbar-host') as HTMLElement;
    this.welcomeHost = root.querySelector('#welcome-host') as HTMLElement;
    this.previewHost = root.querySelector('#preview-host') as HTMLElement;
    this.overlayRoot = root.querySelector('#overlay-root') as HTMLElement;
    this.popoverRoot = root.querySelector('#popover-root') as HTMLElement;
    this.editorStage = root.querySelector('#editor-stage') as HTMLElement;
    this.editorCard = root.querySelector('#editor-card') as HTMLElement;
    this.editorMount = root.querySelector('#editor-mount') as HTMLElement;
    this.dropOverlay = root.querySelector('#drop-overlay') as HTMLElement;

    this.host = new EditorHost(this.editorMount);
    this.host.setCallbacks({
      onEdit: (tab, source) => this.onEditorEdit(tab, source),
      onCursor: (tab) => this.onEditorCursor(tab),
      onFocusChange: () => { /* 保留扩展点 */ },
      onCopy: (tab, text, isLine) => {
        if (isLine) this.showToast(`已复制当前行（${text.replace(/\n$/, '').length} 字符）`, 'ok');
        else this.showToast(`已复制 ${text.length} 个字符`, 'ok');
      },
      onRequestLoadAll: (tab) => { void this.loadAllForTab(tab); },
      onScroll: (tab) => this.onEditorScroll(tab),
    });

    this.commands = buildCommands(this);
    for (const c of this.commands) this.commandIndex.set(c.id, c);

    this.bindGlobalEvents();
    bindPreviewResizer(this);

    // 暴露调试句柄（仅本地渲染进程，不含敏感信息；E2E 与性能基准使用）
    window.__CJ_APP__ = this;
    window.__CJ_DEBUG__ = {
      app: this,
      getState: () => ({
        tabs: this.tabs.length,
        activeId: this.activeId,
        mode: this.activeTab?.mode || null,
        theme: this.settings.theme,
        sidebarCollapsed: this.sidebarCollapsed,
        previewOpen: !!this.activeTab?.previewOpen,
        focusMode: this.focusMode,
        editorKind: this.host.kind,
        rowsInDom: document.querySelectorAll('.ed-row').length,
        findOpen: this.find.open,
        findTotal: this.find.totalFound,
      }),
    };
  }

  // ============================================================
  // 生命周期与启动
  // ============================================================

  async init(): Promise<void> {
    let boot: Bootstrap | null = null;
    try {
      boot = await window.cj.store.bootstrap();
    } catch (err) {
      this.showToast('读取本地配置失败，已使用默认设置：' + errText(err), 'error');
    }
    if (boot) {
      this.settings = normalizeSettings(boot.settings);
      this.recents = Array.isArray(boot.recents) ? boot.recents.slice(0, 12) : [];
      const today = todayKey();
      const st = boot.stats;
      if (st && st.date === today) {
        this.stats = { date: today, words: Math.max(0, Math.round(Number(st.words) || 0)), goal: this.settings.dailyGoal };
      } else {
        this.stats = { date: today, words: 0, goal: this.settings.dailyGoal };
      }
      if (boot.session) {
        this.sidebarTab = boot.session.sidebarTab === 'outline' ? 'outline' : 'files';
        this.sidebarCollapsed = window.innerWidth < 1180 ? true : !!boot.session.sidebarCollapsed;
      } else {
        this.sidebarCollapsed = window.innerWidth < 1180;
      }
      this.isMaximized = !!boot.window?.maximized;

      this.applyThemeDom(this.settings.theme, false);
      applyCssSettings(this.settings);

      await this.restoreSession(boot.session, boot.drafts || {});
    } else {
      this.applyThemeDom(this.settings.theme, false);
      applyCssSettings(this.settings);
      this.renderChrome();
    }

    this.registerIpc();
    this.startTimers();

    // 启动参数带文件（双击文件、拖到 exe 上）与第二实例转交
    try {
      const launchPaths = await window.cj.getLaunchPaths();
      if (Array.isArray(launchPaths) && launchPaths.length) await this.openPaths(launchPaths);
    } catch { /* ignore */ }
    this.updateStatusHost();
    if (this.activeTab) this.focusEditor();
  }

  private registerIpc(): void {
    this.unsubs.push(window.cj.win.onMaximizeChange((max) => {
      this.isMaximized = !!max;
      this.titlebarHost.innerHTML = renderTitleBar(this);
      this.scrollActiveTabIntoView();
    }));
    this.unsubs.push(window.cj.win.onBeforeClose(() => { void this.handleBeforeClose(); }));
    this.unsubs.push(window.cj.onOpenPaths((paths) => {
      if (Array.isArray(paths) && paths.length) void this.openPaths(paths);
    }));
    this.unsubs.push(window.cj.doc.onIndexProgress((p) => {
      if (!p || !p.docId) return;
      this.onHugeIndexEvent({ kind: 'progress', docId: p.docId, payload: p });
    }));
    this.unsubs.push(window.cj.doc.onIndexDone((p) => {
      if (!p || !p.docId) return;
      this.onHugeIndexEvent({ kind: 'done', docId: p.docId, payload: p });
    }));
    this.unsubs.push(window.cj.doc.onSearchProgress((p) => {
      if (!p) return;
      if (!this.find.open || !this.activeHugeJob) return;
      if (p.docId !== this.activeHugeJob.docId || String(p.jobId) !== String(this.activeHugeJob.jobId)) return;
      this.find.progressText = `已扫描 ${formatSize(p.scanned)} / ${formatSize(p.size)} · 命中 ${Number(p.found || 0).toLocaleString('en-US')} 处`;
      updateFindBar(this);
    }));
    this.unsubs.push(window.cj.doc.onExternalChange((p) => { if (p) this.onExternalChange(p); }));
  }

  private startTimers(): void {
    this.focusInterval = window.setInterval(() => {
      const el = document.getElementById('focus-timer');
      if (el) el.textContent = fmtDuration(this.getFocusElapsedMs());
      this.checkDayRollover();
    }, 1000);
    this.draftInterval = window.setInterval(() => { void this.draftTick(); }, 1000);
  }

  private checkDayRollover(): void {
    const today = todayKey();
    if (this.stats.date !== today) {
      this.stats = { date: today, words: 0, goal: this.settings.dailyGoal };
      this.updateWritingCard();
      this.saveStatsSoon();
    }
  }

  // ============================================================
  // 会话恢复与标签构造
  // ============================================================

  private async restoreSession(session: Session | null, drafts: Record<string, string>): Promise<void> {
    if (session && Array.isArray(session.tabs) && session.tabs.length) {
      const wantedActive = session.activeTabId || null;
      for (const st of session.tabs.slice(0, 40)) {
        try {
          await this.restoreOneTab(st, drafts);
        } catch (err) {
          console.warn('恢复标签失败：', err);
        }
      }
      if (this.tabs.length) {
        const act = this.tabs.find((t) => t.id === wantedActive) || this.tabs[0];
        this.activeId = act.id;
        this.updateOutlineNow();
        this.renderChrome();
        this.mountActive();
        this.ensureBaseWords(act);
        this.updateStatusHost();
      } else {
        this.activeId = null;
        this.renderChrome();
      }
    } else {
      this.activeId = null;
      this.outline = [];
      this.renderChrome();
    }
  }

  private async restoreOneTab(st: SessionTab, drafts: Record<string, string>): Promise<void> {
    const draftText = st.draft && drafts[st.id] != null ? drafts[st.id] : undefined;
    const idOk = typeof st.id === 'string' && TAB_ID_RE.test(st.id) && !this.tabs.some((t) => t.id === st.id);

    if (st.path) {
      let res: any;
      try {
        res = await window.cj.doc.open({ path: st.path, encoding: st.encoding, forceNew: true });
      } catch {
        // 原文件已不存在：若有草稿则按未命名草稿恢复，否则跳过
        if (draftText != null) {
          this.tabs.push(this.buildDraftTab(draftText, st.name, idOk ? st.id : newTabId(), st));
        }
        return;
      }
      const tab = this.buildTabFromOpened(res.doc as OpenedDoc, typeof res.text === 'string' ? res.text : '', res.huge);
      if (idOk) tab.id = st.id;
      tab.wrap = !!st.wrap;
      tab.previewOpen = !!st.previewOpen;
      tab.cursor = { line: Math.max(0, st.cursor?.line || 0), col: Math.max(0, st.cursor?.col || 0) };
      tab.anchor = null;
      tab.scrollTopRow = Math.max(0, st.scrollTopRow || 0);
      if (tab.mode === 'full' && draftText != null && tab.model) {
        tab.model = new TextModel(draftText);
        tab.dirty = true;
        tab.draft = true;
        tab.savedVersion = 0;
      }
      this.tabs.push(tab);
      this.drainHugeEvents(tab.docId);
      return;
    }

    if (draftText != null) {
      this.tabs.push(this.buildDraftTab(draftText, st.name, idOk ? st.id : newTabId(), st));
    }
  }

  private buildDraftTab(text: string, name: string, id: string, st: SessionTab): DocTab {
    const tab = this.makeEmptyTab(id, text, name || undefined);
    tab.dirty = true;
    tab.draft = true;
    tab.savedVersion = 0;
    tab.wrap = !!st.wrap;
    tab.previewOpen = false;
    tab.language = st.language || 'plaintext';
    tab.cursor = { line: Math.max(0, st.cursor?.line || 0), col: Math.max(0, st.cursor?.col || 0) };
    tab.scrollTopRow = Math.max(0, st.scrollTopRow || 0);
    return tab;
  }

  private buildTabFromOpened(doc: OpenedDoc, text: string, huge: any): DocTab {
    const id = newTabId();
    const language = doc.language || detectLanguage(doc.name, '');
    const isHuge = doc.mode === 'huge';
    return {
      id,
      path: doc.path,
      name: doc.name,
      encoding: doc.encoding,
      eol: doc.eol,
      language,
      size: doc.size,
      mtimeMs: doc.mtimeMs,
      mode: isHuge ? 'huge' : 'full',
      docId: doc.docId,
      model: isHuge ? null : new TextModel(text),
      savedVersion: 0,
      dirty: false,
      draft: false,
      savedAt: null,
      wrap: defaultWrapFor(language, this.settings.wrapByDefault),
      previewOpen: false,
      cursor: { line: 0, col: 0 },
      anchor: null,
      scrollTopRow: 0,
      hugeFirstLines: isHuge && huge && Array.isArray(huge.firstLines) ? huge.firstLines.slice(0, HUGE_FIRST_LINES) : [],
      canLoadAll: isHuge ? !!(huge && huge.canLoadAll) : doc.size <= EDITABLE_LIMIT,
      hugeProgress: isHuge && huge ? Number(huge.progress) || 0 : 0,
      hugeScannedBytes: 0,
      hugeEstLines: isHuge && huge ? Number(huge.lineCount) || 0 : 0,
      hugeIndexed: false,
      hugeError: '',
      hugeTotalLines: isHuge && huge ? Number(huge.lineCount) || 0 : 0,
      hugeCharCount: isHuge && huge ? Number(huge.charCount) || 0 : 0,
      hugeElapsedMs: 0,
      hugeCheckpoints: 0,
    };
  }

  private makeEmptyTab(id: string, text = '', forcedName?: string): DocTab {
    let name = forcedName || '';
    if (!name) {
      const used = new Set(this.tabs.filter((t) => !t.path).map((t) => t.name));
      let n = 1;
      while (used.has(`未命名-${n}.txt`)) n++;
      name = `未命名-${n}.txt`;
    }
    const model = new TextModel(text);
    return {
      id,
      path: null,
      name,
      encoding: 'utf8',
      eol: 'LF',
      language: 'plaintext',
      size: byteSize(text),
      mtimeMs: 0,
      mode: 'full',
      docId: `local-${id}`,
      model,
      savedVersion: 0,
      dirty: false,
      draft: false,
      savedAt: null,
      wrap: defaultWrapFor('plaintext', this.settings.wrapByDefault),
      previewOpen: false,
      cursor: { line: 0, col: 0 },
      anchor: null,
      scrollTopRow: 0,
      hugeFirstLines: [],
      canLoadAll: false,
      hugeProgress: 0,
      hugeScannedBytes: 0,
      hugeEstLines: 0,
      hugeIndexed: false,
      hugeError: '',
      hugeTotalLines: 0,
      hugeCharCount: 0,
      hugeElapsedMs: 0,
      hugeCheckpoints: 0,
    };
  }

  // ============================================================
  // 标签与编辑宿主
  // ============================================================

  get activeTab(): DocTab | null {
    if (!this.activeId) return null;
    return this.tabs.find((t) => t.id === this.activeId) || null;
  }

  hasTab(): boolean {
    return !!this.activeTab;
  }

  canEdit(): boolean {
    const t = this.activeTab;
    return !!t && t.mode === 'full' && !!t.model;
  }

  canUndo(): boolean {
    return !!this.host.fullEditor && this.host.fullEditor.model.canUndo() && this.activeTab?.mode === 'full';
  }

  canRedo(): boolean {
    return !!this.host.fullEditor && this.host.fullEditor.model.canRedo() && this.activeTab?.mode === 'full';
  }

  canPreview(): boolean {
    const t = this.activeTab;
    return !!t && t.mode === 'full' && !!t.model && supportsPreview(t.language) && previewKind(t.language) !== null;
  }

  isTabDirty(tab: DocTab): boolean {
    if (tab.mode === 'huge') return false;
    return !!tab.model && (tab.dirty || tab.model.version !== tab.savedVersion);
  }

  languageForPath(p: string): string {
    return detectLanguage(baseName(p), '');
  }

  private captureActiveView(): void {
    this.host.captureViewState();
  }

  private closeFindSilent(): void {
    if (this.find.open) this.closeFind(false);
  }

  private activateTabInternal(tab: DocTab, focus = true): void {
    this.closeFindSilent();
    this.closeGoto();
    this.activeId = tab.id;
    this.previewCache = null;
    this.previewCacheTabId = null;
    this.updateOutlineNow();
    this.renderChrome();
    this.mountActive();
    this.ensureBaseWords(tab);
    this.updateStatusHost();
    this.saveSessionSoon();
    if (focus) this.focusEditor();
  }

  activateTab(id: string): void {
    if (!id || id === this.activeId) return;
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return;
    this.closePopover();
    if (this.activeTab) this.captureActiveView();
    this.activateTabInternal(tab, true);
  }

  activateTabIndex(index: number): void {
    if (index < 0 || index >= this.tabs.length) return;
    this.activateTab(this.tabs[index].id);
  }

  nextTab(dir: number): void {
    if (this.tabs.length < 2) return;
    const idx = this.tabs.findIndex((t) => t.id === this.activeId);
    const next = (idx + dir + this.tabs.length) % this.tabs.length;
    this.activateTab(this.tabs[next].id);
  }

  private mountActive(): void {
    const tab = this.activeTab;
    if (!tab) {
      this.host.unmount();
      return;
    }
    const editor = this.host.mount(tab, this.settings, this.focusMode);
    if (!editor) return;
    if (tab.previewOpen) {
      this.refreshPreviewNow();
      this.updatePreviewBodySafe();
    }
  }

  private ensureBaseWords(tab: DocTab): void {
    if (!tab.model || tab.mode !== 'full' || this.tabBaseWords.has(tab.id)) return;
    const m = this.getMetrics(tab);
    if (Number.isFinite(m.words)) this.tabBaseWords.set(tab.id, m.words);
  }

  private focusEditor(): void {
    if (!this.activeTab) return;
    this.host.focus();
  }

  private onTabActivatedInUi(): void {
    // 保留扩展点：标签激活后的统一钩子
  }

  // ============================================================
  // 打开、新建、保存、关闭
  // ============================================================

  private async addRecent(filePath: string): Promise<void> {
    try {
      const list = await window.cj.recents.add(filePath);
      if (Array.isArray(list)) this.recents = list;
      else this.recents = [{ path: filePath, name: baseName(filePath), dir: dirOf(filePath), size: 0, mtimeMs: 0, openedAt: Date.now() }, ...this.recents.filter((r) => !samePath(r.path, filePath))].slice(0, 12);
    } catch { /* 最近列表失败不影响打开 */ }
    this.refreshWelcomeAndSidebarLists();
  }

  private async removeRecent(filePath: string, silent = false): Promise<void> {
    try {
      const list = await window.cj.recents.remove(filePath);
      if (Array.isArray(list)) this.recents = list;
      else this.recents = this.recents.filter((r) => !samePath(r.path, filePath));
    } catch { /* ignore */ }
    this.refreshWelcomeAndSidebarLists();
    if (!silent) this.showToast('已从最近列表移除', 'ok');
  }

  private async clearRecents(): Promise<void> {
    try {
      const list = await window.cj.recents.clear();
      this.recents = Array.isArray(list) ? list : [];
    } catch { /* ignore */ }
    this.refreshWelcomeAndSidebarLists();
    this.showToast('已清空最近列表', 'ok');
  }

  private refreshWelcomeAndSidebarLists(): void {
    if (!this.tabs.length) this.welcomeHost.innerHTML = renderWelcome(this);
    if (!this.sidebarCollapsed) this.sidebarHost.innerHTML = renderSidebar(this);
  }

  newFile(): void {
    this.closePopover();
    this.closeFindSilent();
    const tab = this.makeEmptyTab(newTabId());
    this.tabs.push(tab);
    this.activateTabInternal(tab, true);
  }

  async openFiles(): Promise<void> {
    let paths: string[] = [];
    try {
      paths = await window.cj.dialog.openFiles();
    } catch (err) {
      this.showToast('无法打开文件选择框：' + errText(err), 'error');
      return;
    }
    if (paths && paths.length) await this.openPaths(paths);
  }

  async openPaths(paths: string[], opts: OpenOptions = {}): Promise<void> {
    if (!paths || !paths.length) return;
    this.closePopover();
    this.closeModalIfSimple();
    for (const p of paths) {
      await this.openPath(p, { ...opts, forceNew: undefined, replaceTabId: undefined, activate: true, focus: false });
    }
    if (this.activeTab) this.focusEditor();
    this.saveSessionSoon();
  }

  async openPath(filePath: string, opts: OpenOptions = {}): Promise<DocTab | null> {
    if (!filePath) return null;
    const existing = !opts.replaceTabId && !opts.forceNew && !opts.encoding
      ? this.tabs.find((t) => t.path && samePath(t.path, filePath))
      : null;
    if (existing) {
      if (opts.activate !== false) this.activateTab(existing.id);
      return existing;
    }

    let res: any;
    try {
      res = await window.cj.doc.open({ path: filePath, encoding: opts.encoding, forceNew: true });
    } catch (err) {
      const msg = errText(err);
      this.showToast(msg, 'error');
      if (/不存在|无法访问|ENOENT|无法打开/.test(msg)) void this.removeRecent(filePath, true);
      return null;
    }
    if (!res || !res.doc) return null;

    const doc = res.doc as OpenedDoc;
    const text = typeof res.text === 'string' ? res.text : '';
    let tab = this.buildTabFromOpened(doc, text, res.huge);

    if (opts.replaceTabId) {
      const idx = this.tabs.findIndex((t) => t.id === opts.replaceTabId);
      const old = idx >= 0 ? this.tabs[idx] : null;
      if (old) {
        const oldId = old.id;
        if (old.docId && old.docId !== tab.docId) void window.cj.doc.close(old.docId).catch(() => {});
        tab.id = oldId;
        tab.wrap = opts.preserveView?.wrap ?? old.wrap;
        tab.previewOpen = !!old.previewOpen;
        tab.cursor = opts.preserveView?.cursor ? { ...opts.preserveView.cursor } : { ...old.cursor };
        tab.anchor = opts.preserveView?.anchor ? { ...opts.preserveView.anchor } : null;
        tab.scrollTopRow = opts.preserveView?.scrollTopRow ?? old.scrollTopRow;
        this.tabs[idx] = tab;
        this.metricsCache.delete(oldId);
        this.tabBaseWords.delete(oldId);
        this.lastEditAt.delete(oldId);
        this.lastDraftAt.delete(oldId);
        if (old.mode === 'full') void window.cj.store.clearDraft(oldId).catch(() => {});
      } else {
        this.tabs.push(tab);
      }
    } else {
      this.tabs.push(tab);
    }

    this.drainHugeEvents(tab.docId);

    if (opts.activate !== false) {
      this.closeFindSilent();
      this.closeGoto();
      this.activeId = tab.id;
      this.previewCache = null;
      this.previewCacheTabId = null;
      this.updateOutlineNow();
      this.renderChrome();
      this.mountActive();
      this.ensureBaseWords(tab);
      this.updateStatusHost();
      if (opts.focus !== false) this.focusEditor();
    }
    if (doc.path) await this.addRecent(doc.path);
    this.saveSessionSoon();
    return tab;
  }

  private closeModalIfSimple(): void {
    if (this.modal && this.modal.type !== 'confirm') {
      this.modal = null;
      this.renderOverlayRoot();
    }
  }

  private async saveTab(tab: DocTab, saveAs: boolean): Promise<boolean> {
    if (!tab || tab.mode !== 'full' || !tab.model) {
      this.showToast(tab && tab.mode === 'huge' ? '极速模式只读，无法保存' : '没有可保存的文档', 'info');
      return false;
    }
    let target = tab.path;
    if (saveAs || !target) {
      let picked: string | null = null;
      try {
        picked = await window.cj.dialog.saveAs({ defaultPath: target || tab.name, title: saveAs ? '另存为' : '保存文档' });
      } catch (err) {
        this.showToast('无法打开保存对话框：' + errText(err), 'error');
        return false;
      }
      if (!picked) return false;
      target = picked;
    }
    const model = tab.model;
    const isActive = tab.id === this.activeId;
    this.statusMessage = '正在保存…';
    if (isActive) this.updateStatusHost();
    try {
      const res = await window.cj.doc.save({
        path: target,
        text: model.getText(),
        encoding: tab.encoding,
        eol: tab.eol,
        docId: tab.docId,
      });
      const oldName = tab.name;
      const newName = baseName(res?.path || target);
      const prevLang = tab.language;
      tab.path = res?.path || target;
      tab.name = newName;
      tab.size = Number(res?.size) || byteSize(model.getText());
      tab.mtimeMs = Number(res?.mtimeMs) || Date.now();
      tab.savedAt = Date.now();
      this.savedAt = tab.savedAt;
      tab.savedVersion = model.version;
      tab.dirty = false;
      tab.draft = false;
      this.saveFailed = false;
      this.statusMessage = '';
      if (oldName !== newName) {
        const detected = detectLanguage(newName, model.lineAt(0).slice(0, 200));
        if (detected !== tab.language && detected !== 'plaintext') tab.language = detected;
        else if (detected === 'plaintext' && prevLang === 'plaintext') tab.language = 'plaintext';
      }
      void window.cj.store.clearDraft(tab.id).catch(() => {});
      this.metricsCache.delete(tab.id);
      if (this.lastEditAt.get(tab.id)) this.lastEditAt.delete(tab.id);
      if (isActive) {
        if (prevLang !== tab.language && this.host.fullEditor) {
          this.host.setLanguage(tab.language);
          this.updateOutlineNow();
        }
        this.renderChrome();
        this.refreshPreviewIfOpen();
      } else {
        this.renderChrome();
      }
      this.addRecent(tab.path);
      this.updateStatusHost();
      if (saveAs) this.showToast(`已另存为「${tab.name}」`, 'ok');
      this.saveSessionSoon();
      return true;
    } catch (err) {
      this.saveFailed = true;
      this.statusMessage = '';
      if (isActive) this.updateStatusHost();
      this.showToast('保存失败：' + errText(err), 'error');
      return false;
    }
  }

  async saveActive(saveAs: boolean): Promise<boolean> {
    const tab = this.activeTab;
    if (!tab) return false;
    if (tab.mode !== 'full') {
      this.showToast('极速模式只读，无法保存', 'info');
      return false;
    }
    return this.saveTab(tab, saveAs);
  }

  closeTab(id: string | null): void {
    if (!id) return;
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return;
    if (this.isTabDirty(tab)) {
      this.showConfirm({
        tag: 'close-' + tab.id,
        title: '保存对这份文书的修改？',
        message: `「${tab.name}」有尚未保存的修改。`,
        detail: '选择「不保存」将丢弃本次修改；选择「取消」回到纸面继续编辑。',
        buttons: [
          { label: '取消', kind: 'ghost', value: 'cancel', onClick: () => this.focusEditor() },
          { label: '不保存', kind: 'danger', value: 'discard', onClick: () => { void this.discardAndClose(tab); } },
          { label: '保存并关闭', kind: 'primary', value: 'save', onClick: () => { void this.saveAndClose(tab); } },
        ],
      });
      return;
    }
    this.finalizeClose(tab, false);
  }

  private async discardAndClose(tab: DocTab): Promise<void> {
    if (tab.mode === 'full') {
      try { await window.cj.store.clearDraft(tab.id); } catch { /* ignore */ }
    }
    this.finalizeClose(tab, true);
  }

  private async saveAndClose(tab: DocTab): Promise<void> {
    const ok = await this.saveTab(tab, false);
    if (!ok) return;
    this.finalizeClose(tab, false);
  }

  private finalizeClose(tab: DocTab, discarded: boolean): void {
    const idx = this.tabs.findIndex((t) => t.id === tab.id);
    if (idx < 0) return;
    const wasActive = this.activeId === tab.id;
    if (wasActive) this.captureActiveView();
    this.tabs.splice(idx, 1);
    void window.cj.doc.close(tab.docId).catch(() => {});
    if (discarded) void window.cj.store.clearDraft(tab.id).catch(() => {});
    this.metricsCache.delete(tab.id);
    this.tabBaseWords.delete(tab.id);
    this.lastEditAt.delete(tab.id);
    this.lastDraftAt.delete(tab.id);
    if (wasActive) {
      this.closeFindSilent();
      this.closeGoto();
      this.previewCache = null;
      this.previewCacheTabId = null;
      const next = this.tabs[idx] || this.tabs[idx - 1] || null;
      this.activeId = next ? next.id : null;
      if (!next) {
        this.host.unmount();
        this.outline = [];
        this.renderChrome();
        this.focusEditor();
      } else {
        this.activateTabInternal(next, true);
      }
    } else {
      this.renderChrome();
    }
    this.updateStatusHost();
    this.saveSessionSoon();
  }

  revealActive(): void {
    const tab = this.activeTab;
    if (!tab || !tab.path) return;
    void window.cj.doc.reveal(tab.path).catch((err) => this.showToast('无法打开所在文件夹：' + errText(err), 'error'));
  }

  reloadActive(): void {
    const tab = this.activeTab;
    if (!tab || !tab.path) return;
    if (this.isTabDirty(tab)) {
      this.showConfirm({
        tag: 'reload-' + tab.id,
        title: '重新从磁盘载入？',
        message: `「${tab.name}」有尚未保存的修改，重新载入会丢弃它们。`,
        buttons: [
          { label: '取消', kind: 'ghost', value: 'cancel' },
          { label: '重新载入', kind: 'primary', value: 'reload', onClick: () => { void this.reloadWithoutConfirm(); } },
        ],
      });
      return;
    }
    void this.reloadWithoutConfirm();
  }

  private async reloadTab(tab: DocTab): Promise<void> {
    if (!tab.path) return;
    const isActive = tab.id === this.activeId;
    if (isActive) this.captureActiveView();
    const view = { cursor: { ...tab.cursor }, anchor: tab.anchor ? { ...tab.anchor } : null, scrollTopRow: tab.scrollTopRow, wrap: tab.wrap };
    if (isActive) this.closeFindSilent();
    const result = await this.openPath(tab.path, { encoding: tab.encoding, forceNew: true, replaceTabId: tab.id, preserveView: view, activate: isActive, focus: isActive });
    if (!result) return;
    try { await window.cj.store.clearDraft(tab.id); } catch { /* ignore */ }
    if (isActive) {
      this.showToast('已从磁盘重新载入', 'ok');
      this.updateStatusHost();
    }
  }

  private async reloadWithoutConfirm(): Promise<void> {
    const tab = this.activeTab;
    if (!tab) return;
    await this.reloadTab(tab);
  }

  async loadAllForActiveTab(): Promise<void> {
    const tab = this.activeTab;
    if (tab) await this.loadAllForTab(tab);
  }

  private async loadAllForTab(tab: DocTab): Promise<void> {
    if (tab.mode !== 'huge') return;
    if (!tab.canLoadAll) {
      this.showToast('超过 128 MiB 的文件为保证不卡顿仅支持极速查看', 'info');
      return;
    }
    if (tab.hugeSearching) return;
    tab.hugeSearching = true;
    const isActive = tab.id === this.activeId;
    if (isActive) {
      this.host.setHugeLoading(tab, true);
      this.statusMessage = '正在载入完整编辑…';
      this.updateStatusHost();
    }
    try {
      const res = await window.cj.doc.loadAll(tab.docId);
      const text = typeof res?.text === 'string' ? res.text : '';
      tab.mode = 'full';
      tab.model = new TextModel(text);
      tab.savedVersion = 0;
      tab.dirty = false;
      tab.draft = false;
      tab.savedAt = Date.now();
      tab.savedVersion = tab.model.version;
      tab.size = Number(res?.size) || byteSize(text);
      tab.mtimeMs = Number(res?.mtimeMs) || tab.mtimeMs;
      tab.wrap = defaultWrapFor(tab.language, this.settings.wrapByDefault);
      tab.cursor = { line: 0, col: 0 };
      tab.anchor = null;
      tab.scrollTopRow = 0;
      tab.hugeIndexed = true;
      tab.hugeSearching = false;
      this.metricsCache.delete(tab.id);
      this.tabBaseWords.delete(tab.id);
      if (isActive) {
        this.closeFindSilent();
        this.statusMessage = '';
        this.previewCache = null;
        this.updateOutlineNow();
        this.renderChrome();
        this.mountActive();
        this.ensureBaseWords(tab);
        this.updateStatusHost();
        this.focusEditor();
      } else {
        this.renderChrome();
      }
      this.showToast('已载入完整编辑，现在可以自由修改', 'ok');
      this.saveSessionSoon();
    } catch (err) {
      tab.hugeSearching = false;
      if (isActive) {
        this.statusMessage = '';
        this.host.setHugeLoading(tab, false);
        this.updateStatusHost();
      }
      this.showToast('载入完整编辑失败：' + errText(err), 'error');
    }
  }

  // ============================================================
  // 极速模式索引事件
  // ============================================================

  private onHugeIndexEvent(ev: HugeEvent): void {
    const tab = this.tabs.find((t) => t.docId === ev.docId && t.mode === 'huge');
    if (!tab) {
      this.pendingHugeEvents.push(ev);
      if (this.pendingHugeEvents.length > 40) this.pendingHugeEvents.shift();
      return;
    }
    this.applyHugeEventToTab(tab, ev);
  }

  private drainHugeEvents(docId: string): void {
    const tab = this.tabs.find((t) => t.docId === docId && t.mode === 'huge');
    if (!tab) return;
    const rest: HugeEvent[] = [];
    for (const ev of this.pendingHugeEvents) {
      if (ev.docId === docId) this.applyHugeEventToTab(tab, ev);
      else rest.push(ev);
    }
    this.pendingHugeEvents = rest;
  }

  private applyHugeEventToTab(tab: DocTab, ev: HugeEvent): void {
    const p = ev.payload || {};
    let normalized: any;
    if (ev.kind === 'progress') {
      tab.hugeProgress = clamp(Number(p.progress) || 0, 0, 1);
      tab.hugeEstLines = Math.max(0, Number(p.lines) || 0);
      tab.hugeScannedBytes = Math.max(0, Number(p.scannedBytes) || 0);
      normalized = { progress: tab.hugeProgress, lines: tab.hugeEstLines, scannedBytes: tab.hugeScannedBytes };
    } else if (p.error) {
      tab.hugeError = String(p.error);
      normalized = { error: tab.hugeError };
    } else {
      tab.hugeIndexed = true;
      tab.hugeProgress = 1;
      tab.hugeError = '';
      tab.hugeTotalLines = Math.max(1, Number(p.totalLines) || 1);
      tab.hugeCharCount = Math.max(0, Number(p.charCount) || 0);
      tab.hugeElapsedMs = Math.max(0, Number(p.elapsedMs) || 0);
      tab.hugeCheckpoints = Math.max(0, Number(p.checkpointsCount) || 0);
      normalized = {
        indexed: true, totalLines: tab.hugeTotalLines, charCount: tab.hugeCharCount,
        elapsedMs: tab.hugeElapsedMs, checkpointsCount: tab.hugeCheckpoints,
        longestLineBytes: Number(p.longestLineBytes) || 0,
      };
    }
    if (this.activeTab === tab) {
      if (this.host.tab === tab) this.host.updateHugeInfo(normalized);
      this.scheduleStatus();
    }
  }

  // ============================================================
  // 外部修改
  // ============================================================

  private onExternalChange(p: { path: string; size: number; mtimeMs: number; docId?: string }): void {
    const tab = this.tabs.find((t) => t.docId === p.docId) || this.tabs.find((t) => t.path && samePath(t.path, p.path));
    if (!tab) return;
    const tag = 'external-' + tab.id;
    if (this.modal && this.modal.type === 'confirm' && this.modal.confirm.tag === tag) return;
    tab.mtimeMs = p.mtimeMs;
    tab.size = p.size;
    const dirty = this.isTabDirty(tab);
    this.showConfirm({
      tag,
      title: '文件已在外部被修改',
      message: `「${tab.name}」在磁盘上发生了变化${tab.mode === 'huge' ? '' : ''}。`,
      detail: dirty ? '重新载入会丢弃你尚未保存的修改；选择「忽略」则保留当前纸面上的内容。' : '重新载入即可查看磁盘上的最新内容。',
      buttons: [
        { label: '忽略', kind: 'ghost', value: 'ignore', onClick: () => { if (this.activeTab === tab) { tab.mtimeMs = p.mtimeMs; tab.size = p.size; } } },
        { label: '重新载入', kind: 'primary', value: 'reload', onClick: () => { void this.reloadTab(tab); } },
      ],
    });
  }

  // ============================================================
  // 编辑事件、字数、预览、大纲
  // ============================================================

  private onEditorEdit(tab: DocTab, source: 'edit' | 'undo' | 'redo' | 'bulk'): void {
    if (tab !== this.activeTab) return;
    const wasDirty = tab.dirty;
    if (tab.model) {
      tab.size = byteSize(tab.model.getText());
      if (tab.model.version !== tab.savedVersion) tab.dirty = true;
      this.lastEditAt.set(tab.id, Date.now());
    }
    if (!wasDirty && tab.dirty) this.refreshDirtyUI();
    else if (wasDirty && !tab.dirty) this.refreshDirtyUI();
    this.scheduleStatus();
    this.scheduleOutline();
    this.schedulePreview();
    this.scheduleWordStats();
    this.saveSessionSoon();
    if (this.find.open && this.activeTab?.mode === 'full' && source !== 'bulk') {
      // 文本变化后，当前查找结果已过期：若替换流程已接管则由其调度
      if (!this.isReplacing) this.scheduleFind(180);
    }
  }

  private onEditorCursor(tab: DocTab): void {
    if (tab !== this.activeTab) return;
    this.scheduleStatus();
  }

  private onEditorScroll(tab: DocTab): void {
    if (tab !== this.activeTab) return;
    this.scheduleStatus();
  }

  private refreshDirtyUI(): void {
    const tab = this.activeTab;
    if (!tab) return;
    this.titlebarHost.innerHTML = renderTitleBar(this);
    this.scrollActiveTabIntoView();
    this.updatePaperHead();
    if (!this.sidebarCollapsed) this.sidebarHost.innerHTML = renderSidebar(this);
  }

  getTodayWords(): number {
    return Math.max(0, Math.round(this.stats.words || 0));
  }

  getFocusElapsedMs(): number {
    return Math.max(0, Date.now() - this.focusStartedAt);
  }

  private getMetrics(tab: DocTab): Metrics {
    if (!tab.model) return { version: -1, words: NaN, lines: tab.hugeTotalLines || tab.hugeEstLines || 0, chars: tab.hugeCharCount || 0 };
    const cached = this.metricsCache.get(tab.id);
    if (cached && cached.version === tab.model.version) return cached;
    const text = tab.model.getText();
    let m: Metrics;
    if (text.length > WORD_STATS_LIMIT) {
      m = { version: tab.model.version, words: NaN, lines: tab.model.lineCount, chars: text.length };
    } else {
      const st = analyzeText(text);
      m = { version: tab.model.version, words: st.words, lines: tab.model.lineCount, chars: st.chars };
    }
    this.metricsCache.set(tab.id, m);
    return m;
  }

  private scheduleWordStats(): void {
    if (this.statsWordTimer) window.clearTimeout(this.statsWordTimer);
    this.statsWordTimer = window.setTimeout(() => {
      this.statsWordTimer = null;
      this.updateTodayWordsFromActive();
    }, 260);
  }

  private updateTodayWordsFromActive(): void {
    const tab = this.activeTab;
    if (!tab || tab.mode !== 'full' || !tab.model) return;
    const m = this.getMetrics(tab);
    if (!Number.isFinite(m.words)) return;
    if (!this.tabBaseWords.has(tab.id)) {
      this.tabBaseWords.set(tab.id, m.words);
      return;
    }
    const base = this.tabBaseWords.get(tab.id)!;
    const delta = m.words - base;
    if (delta > 0) {
      const today = todayKey();
      if (this.stats.date !== today) this.stats = { date: today, words: 0, goal: this.settings.dailyGoal };
      this.stats.words += delta;
      this.stats.goal = this.settings.dailyGoal;
      this.tabBaseWords.set(tab.id, m.words);
      this.updateWritingCard();
      this.saveStatsSoon();
    }
  }

  private saveStatsSoon(): void {
    if (this.statsSaveTimer) window.clearTimeout(this.statsSaveTimer);
    this.statsSaveTimer = window.setTimeout(() => {
      this.statsSaveTimer = null;
      void window.cj.store.saveStats({ date: this.stats.date, words: this.stats.words, goal: this.settings.dailyGoal }).catch(() => {});
    }, 500);
  }

  private updateWritingCard(): void {
    const old = document.querySelector('.writing-card');
    if (old && old.parentElement) {
      const temp = document.createElement('div');
      temp.innerHTML = renderWritingCard(this).trim();
      const next = temp.firstElementChild;
      if (next) old.replaceWith(next);
    }
  }

  private updateOutlineNow(): void {
    const tab = this.activeTab;
    if (tab && tab.mode === 'full' && tab.model && supportsOutline(tab.language)) {
      this.outline = extractOutline(tab.model.lines, tab.language, 400);
    } else {
      this.outline = [];
    }
  }

  private scheduleOutline(): void {
    if (this.sidebarTab !== 'outline') return;
    if (this.outlineTimer) window.clearTimeout(this.outlineTimer);
    this.outlineTimer = window.setTimeout(() => {
      this.outlineTimer = null;
      this.updateOutlineNow();
      if (this.sidebarTab === 'outline' && !this.sidebarCollapsed) {
        this.sidebarHost.innerHTML = renderSidebar(this);
      }
    }, 260);
  }

  refreshOutlineNow(): void {
    this.updateOutlineNow();
    if (!this.sidebarCollapsed) this.sidebarHost.innerHTML = renderSidebar(this);
  }

  private htmlPreviewTheme(): HtmlPreviewTheme | undefined {
    try {
      const cs = getComputedStyle(document.documentElement);
      const v = (name: string, fallback: string) => (cs.getPropertyValue(name) || '').trim() || fallback;
      return {
        bg: v('--bg-paper', '#faf3e6'), ink: v('--ink', '#3b2f26'), accent: v('--accent', '#b4552f'),
        line: v('--line', '#ddcfb8'), codeBg: v('--bg-paper-2', '#f3ead9'),
      };
    } catch {
      return undefined;
    }
  }

  private schedulePreview(): void {
    if (!this.activeTab?.previewOpen) return;
    if (this.previewTimer) window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => {
      this.previewTimer = null;
      this.refreshPreviewIfOpen();
    }, 280);
  }

  private refreshPreviewIfOpen(): void {
    const tab = this.activeTab;
    if (!tab || !tab.previewOpen) return;
    this.refreshPreviewNow();
    this.updatePreviewBodySafe();
  }

  private refreshPreviewNow(): void {
    const tab = this.activeTab;
    if (!tab || !tab.previewOpen) return;
    const labelMap: Record<string, string> = {
      markdown: 'Markdown', html: 'HTML 安全预览', txt: 'TXT 阅读视图', json: 'JSON 阅读',
      jsonc: 'JSONC 阅读', csv: 'CSV 表格', tsv: 'TSV 表格',
    };
    const kind = previewKind(tab.language);
    const label = labelMap[kind || ''] || getLang(tab.language).name;
    let result: PreviewResult;
    if (tab.mode !== 'full' || !tab.model) {
      result = { kind: 'message', message: '极速模式只读，不渲染预览。点击「载入完整编辑」后即可查看排版效果。' };
    } else if (!kind) {
      result = { kind: 'message', message: `「${getLang(tab.language).name}」没有对应的预览视图。` };
    } else {
      const text = tab.model.getText();
      if (text.length > MAX_PREVIEW_CHARS) {
        result = { kind: 'message', message: `文档约 ${fmtCount(text.length)} 字符，超过 ${fmtCount(MAX_PREVIEW_CHARS)} 字符的预览上限；为保证流畅暂不渲染，编辑不受影响。` };
      } else {
        try {
          result = renderPreview(kind, text, { htmlTheme: this.htmlPreviewTheme() });
        } catch (err) {
          result = { kind: 'error', message: errText(err) };
        }
      }
    }
    this.previewCache = { label, result, updatedAt: Date.now() };
    this.previewCacheTabId = tab.id;
  }

  private updatePreviewBodySafe(): void {
    const old = document.getElementById('preview-body');
    const scrollTop = old ? old.scrollTop : 0;
    updatePreviewBody(this);
    const body = document.getElementById('preview-body');
    if (body && scrollTop > 0) {
      body.scrollTop = Math.min(scrollTop, Math.max(0, body.scrollHeight - body.clientHeight));
    }
  }

  togglePreview(): void {
    const tab = this.activeTab;
    if (!tab) return;
    if (tab.previewOpen) {
      tab.previewOpen = false;
      this.renderChrome();
      this.updateStatusHost();
      this.saveSessionSoon();
      this.focusEditor();
      return;
    }
    if (!this.canPreview()) {
      this.showToast('当前格式或模式不支持预览' + (tab.mode === 'huge' ? '（极速模式只读）' : ''), 'info');
      return;
    }
    tab.previewOpen = true;
    this.previewCache = null;
    this.previewCacheTabId = null;
    this.refreshPreviewNow();
    this.renderChrome();
    this.updateStatusHost();
    this.saveSessionSoon();
    this.focusEditor();
  }

  setPreviewRatio(ratio: number): void {
    this.previewRatio = clamp(ratio, 0.28, 0.72);
    this.previewHost.style.width = `${(this.previewRatio * 100).toFixed(2)}%`;
    const pane = document.getElementById('preview-pane');
    if (pane) pane.style.width = '100%';
  }

  // ============================================================
  // 视图、主题、设置
  // ============================================================

  toggleSidebar(): void {
    if (this.focusMode) return;
    this.sidebarCollapsed = !this.sidebarCollapsed;
    this.renderChrome();
    this.saveSessionSoon();
  }

  toggleWrap(): void {
    const tab = this.activeTab;
    if (!tab || tab.mode !== 'full' || !tab.model) {
      this.showToast('极速模式只读，无法切换自动换行', 'info');
      return;
    }
    const next = this.host.toggleWrap();
    if (next == null) return;
    tab.wrap = next;
    if (next && !wrapAllowed(tab.model.lineCount, tab.model.totalChars)) {
      this.showToast('文档超过自动换行阈值（30 万行 / 1200 万字符），已保持不换行', 'info');
    } else {
      this.showToast(next ? '已开启自动换行' : '已关闭自动换行，Shift+滚轮 可水平查看', 'ok');
    }
    this.refreshToolbar();
    this.updatePaperHead();
    this.scheduleStatus();
    this.saveSessionSoon();
    this.focusEditor();
  }

  toggleTypewriter(): void {
    this.settings.typewriter = !this.settings.typewriter;
    this.applySettingsLive(true);
    this.saveSettingsSoon();
    this.showToast(this.settings.typewriter ? '已开启打字机滚动' : '已关闭打字机滚动', 'ok');
  }

  zoomIn(): void {
    this.setFontSize(this.settings.fontSize + 1);
  }

  zoomOut(): void {
    this.setFontSize(this.settings.fontSize - 1);
  }

  zoomReset(): void {
    this.setFontSize(17);
  }

  private setFontSize(n: number): void {
    const size = Math.round(clamp(n, 13, 28));
    if (size === this.settings.fontSize) return;
    this.settings.fontSize = size;
    this.applySettingsLive(true);
    this.saveSettingsSoon();
  }

  toggleFocusMode(): void {
    this.focusMode = !this.focusMode;
    if (this.focusMode) {
      this.closePopover();
      this.closeGoto();
    }
    this.renderChrome();
    this.host.updateSettings(this.settings, this.focusMode);
    this.updateStatusHost();
    this.focusEditor();
  }

  showOutline(): void {
    const wasFocus = this.focusMode;
    this.focusMode = false;
    this.sidebarCollapsed = false;
    this.sidebarTab = 'outline';
    this.updateOutlineNow();
    this.renderChrome();
    if (wasFocus) this.host.updateSettings(this.settings, false);
    this.updateStatusHost();
    this.focusEditor();
    this.saveSessionSoon();
  }

  private applyThemeDom(theme: ThemeId, animate: boolean): void {
    const rootEl = document.documentElement;
    if (animate) {
      rootEl.classList.add('theme-anim');
      window.setTimeout(() => rootEl.classList.remove('theme-anim'), 280);
    }
    rootEl.dataset.theme = theme;
  }

  setTheme(id: ThemeId, opts: { keepModal?: boolean } = {}): void {
    if (!THEME_MAP.has(id)) return;
    const changed = this.settings.theme !== id;
    this.settings.theme = id;
    this.applyThemeDom(id, changed);
    this.saveSettingsSoon();
    if (this.popover?.type === 'theme') this.renderPopoverRoot();
    if (this.modal?.type === 'settings') this.renderOverlayRoot();
    if (this.activeTab?.previewOpen && changed) this.refreshPreviewIfOpen();
    this.updateStatusHost();
    if (this.modal?.type === 'settings') this.focusModalFirst();
  }

  private applySettingsLive(syncHost = false): void {
    applyCssSettings(this.settings);
    this.applyThemeDom(this.settings.theme, false);
    if (this.hostSettingsTimer) {
      window.clearTimeout(this.hostSettingsTimer);
      this.hostSettingsTimer = null;
    }
    if (syncHost) {
      this.host.updateSettings(this.settings, this.focusMode);
    } else if (!this.hostSettingsTimer) {
      this.hostSettingsTimer = window.setTimeout(() => {
        this.hostSettingsTimer = null;
        this.host.updateSettings(this.settings, this.focusMode);
      }, 40);
    }
    this.stats.goal = this.settings.dailyGoal;
    this.updateWritingCard();
    this.updateStatusHost();
  }

  private saveSettingsSoon(): void {
    if (this.settingsSaveTimer) window.clearTimeout(this.settingsSaveTimer);
    this.settingsSaveTimer = window.setTimeout(() => {
      this.settingsSaveTimer = null;
      void window.cj.store.saveSettings(this.settings).catch((err) => this.showToast('保存设置失败：' + errText(err), 'error'));
    }, 300);
  }

  onSettingInput(key: string, raw: string): void {
    const s = this.settings as any;
    let value: any = raw;
    if (key === 'fontSize') value = Math.round(Number(raw));
    else if (key === 'lineHeight') value = Math.round(Number(raw) * 20) / 20;
    else if (key === 'letterSpacing') value = Math.round(Number(raw) * 1000) / 1000;
    else if (key === 'dailyGoal') value = Math.round(Number(raw) / 100) * 100;
    else if (key === 'tabSize') value = Number(raw);
    if (key === 'fontSize' || key === 'lineHeight' || key === 'letterSpacing' || key === 'dailyGoal') {
      if (!Number.isFinite(value)) return;
    }
    s[key] = value;
    const norm = normalizeSettings(this.settings);
    (this.settings as any) = norm;
    const valEl = document.getElementById(`set-val-${key}`);
    if (valEl) {
      if (key === 'fontSize') valEl.textContent = `${norm.fontSize} px`;
      else if (key === 'lineHeight') valEl.textContent = norm.lineHeight.toFixed(2);
      else if (key === 'letterSpacing') valEl.textContent = `${norm.letterSpacing.toFixed(3)} em`;
    }
    this.applySettingsLive(false);
    this.saveSettingsSoon();
  }

  onSettingCommit(key: string, raw: string): void {
    if (key === 'dailyGoal') {
      const goal = Math.round(clamp(Number(raw) || this.settings.dailyGoal, 200, 20000) / 100) * 100;
      this.settings.dailyGoal = goal;
      this.stats.goal = goal;
      const input = document.querySelector('[data-setting="dailyGoal"]') as HTMLInputElement | null;
      if (input) input.value = String(goal);
      this.applySettingsLive(true);
      this.saveSettingsSoon();
    }
  }

  settingsToggle(key: string): void {
    const s = this.settings as any;
    if (typeof s[key] !== 'boolean') return;
    s[key] = !s[key];
    this.applySettingsLive(true);
    this.saveSettingsSoon();
    if (this.modal?.type === 'settings') this.renderOverlayRoot();
    this.refocusSettingsControl(`[data-action="settings.toggle"][data-key="${key}"]`);
    if (key === 'typewriter') this.showToast(s[key] ? '已开启打字机滚动' : '已关闭打字机滚动', 'ok');
  }

  settingsChoose(key: string, rawValue: string): void {
    const s = this.settings as any;
    let value: any = rawValue;
    if (key === 'tabSize') value = Number(rawValue);
    s[key] = value;
    this.settings = normalizeSettings(this.settings);
    this.applySettingsLive(true);
    this.saveSettingsSoon();
    if (this.modal?.type === 'settings') this.renderOverlayRoot();
    this.refocusSettingsControl(`[data-action="settings.choose"][data-key="${key}"][data-value="${rawValue}"]`);
    this.focusEditorIfNoModal();
  }

  private refocusSettingsControl(selector: string): void {
    window.requestAnimationFrame(() => {
      const el = document.querySelector(selector) as HTMLElement | null;
      if (el && this.modal?.type === 'settings') el.focus();
    });
  }

  private focusEditorIfNoModal(): void {
    if (!this.modal) this.focusEditor();
  }

  // ============================================================
  // 剪贴板与编辑命令
  // ============================================================

  undo(): void {
    const ed = this.host.fullEditor;
    if (!ed) return;
    ed.undo();
  }

  redo(): void {
    const ed = this.host.fullEditor;
    if (!ed) return;
    ed.redo();
  }

  async copy(): Promise<void> {
    const tab = this.activeTab;
    if (!tab) return;
    const ed = this.host.fullEditor;
    if (ed) {
      await ed.copy();
      return;
    }
    const adapter = this.host.hugeAdapter;
    if (adapter) {
      const text = adapter.getVisibleText();
      if (!text) {
        this.showToast('当前视口没有可复制的文本', 'info');
        return;
      }
      await window.cj.clip.writeText(text);
      this.showToast(`已复制当前可见的 ${text.length} 个字符（极速模式）`, 'ok');
    }
  }

  async cut(): Promise<void> {
    const ed = this.host.fullEditor;
    if (!ed) {
      this.showToast('极速模式只读，无法剪切', 'info');
      return;
    }
    await ed.cut();
  }

  async paste(): Promise<void> {
    const ed = this.host.fullEditor;
    if (!ed) {
      this.showToast('极速模式只读，无法粘贴', 'info');
      return;
    }
    await ed.paste();
  }

  selectAll(): void {
    const ed = this.host.fullEditor;
    if (!ed) {
      this.showToast('极速模式只读；按 Ctrl+C 可复制当前可见行', 'info');
      return;
    }
    ed.selectAll();
  }

  transformSelection(tool: string, label: string): void {
    const tab = this.activeTab;
    const ed = this.host.fullEditor;
    if (!tab || tab.mode !== 'full' || !tab.model || !ed) {
      this.showToast('极速模式只读，文本工具需先「载入完整编辑」', 'info');
      return;
    }
    this.closePopover();
    try {
      if (tool === 'insertDateTime') {
        const res = insertDateTime('');
        ed.insertText(res.text);
        this.showToast(`已插入日期时间 ${res.text}`, 'ok');
        return;
      }
      const fn = TOOL_FUNCTIONS[tool];
      if (!fn) {
        this.showToast('未知的文本工具：' + label, 'error');
        return;
      }
      const range = ed.getSelectionRange();
      const target = range ? ed.getSelectedText() : tab.model.getText();
      const res = fn(target);
      let start: Pos, end: Pos;
      if (range) {
        start = { ...range.start };
        end = { ...range.end };
      } else {
        const last = tab.model.lineCount - 1;
        start = { line: 0, col: 0 };
        end = { line: last, col: tab.model.lineAt(last).length };
      }
      if (res.text === target) {
        this.showToast(res.message || '内容没有变化', 'ok');
        return;
      }
      ed.applyReplacement(start, end, res.text, 'bulk');
      this.showToast(`${res.message}${range ? '（选区）' : '（全文）'}`, 'ok');
    } catch (err) {
      this.showToast(errText(err), 'error');
    }
  }

  // ============================================================
  // 查找与替换
  // ============================================================

  private resetFindResults(): void {
    this.find.matches = [];
    this.find.current = -1;
    this.find.totalFound = 0;
    this.find.truncated = false;
    this.find.error = '';
    this.find.progressText = '';
    this.find.searching = false;
  }

  openFind(replace: boolean): void {
    const tab = this.activeTab;
    if (!tab) return;
    const ed = this.host.fullEditor;
    if (replace && !ed) {
      this.showToast('极速模式只读，无法替换', 'info');
      return;
    }
    if (!this.find.open) {
      this.resetFindResults();
    }
    let sel = '';
    if (ed) {
      const txt = ed.getSelectedText();
      if (txt && !txt.includes('\n') && txt.length <= 200) sel = txt;
    }
    if (sel) this.find.query = sel;
    this.find.replaceOpen = !!replace && !!ed;
    this.find.open = true;
    this.finishFindOpen();
  }

  private finishFindOpen(): void {
    const f = this.find;
    f.matches = [];
    f.current = -1;
    f.totalFound = 0;
    f.truncated = false;
    f.error = '';
    f.progressText = '';
    f.searching = false;
    this.findSeq++;
    this.cancelHugeSearch();
    if (this.findTimer) {
      window.clearTimeout(this.findTimer);
      this.findTimer = null;
    }
    this.lastFindKey = '';
    if (this.host.fullEditor) this.host.fullEditor.clearSearch();
    this.host.hugeAdapter?.setSearchActive(false);
    this.findbarHost.innerHTML = renderFindBar(this);
    const input = document.getElementById('find-input') as HTMLInputElement | null;
    if (input) {
      input.focus();
      if (f.query) input.select();
    }
    if (f.query) this.scheduleFind(0);
    else updateFindBar(this);
  }

  closeFind(focus = true): void {
    if (!this.find.open) return;
    this.find.open = false;
    this.findSeq++;
    this.cancelHugeSearch();
    if (this.findTimer) {
      window.clearTimeout(this.findTimer);
      this.findTimer = null;
    }
    this.lastFindKey = '';
    this.resetFindResults();
    this.find.progressText = '';
    this.host.fullEditor?.clearSearch();
    this.host.hugeAdapter?.setSearchActive(false);
    this.findbarHost.innerHTML = '';
    if (focus) this.focusEditor();
  }

  private cancelHugeSearch(): void {
    const job = this.activeHugeJob;
    this.activeHugeJob = null;
    if (job) {
      void window.cj.doc.cancelSearch({ docId: job.docId }).catch(() => {});
    }
  }

  private findRunKey(): string {
    const o = this.find.options;
    return `${this.find.query}\u0000${o.caseSensitive ? 1 : 0}${o.wholeWord ? 1 : 0}${o.regex ? 1 : 0}`;
  }

  private scheduleFind(delay: number): void {
    if (this.findTimer) window.clearTimeout(this.findTimer);
    this.findTimer = window.setTimeout(() => {
      this.findTimer = null;
      void this.runFind(false);
    }, delay);
  }

  private async runFind(keepCurrent: boolean): Promise<void> {
    const tab = this.activeTab;
    const f = this.find;
    if (!f.open || !tab) return;
    const seq = ++this.findSeq;
    const query = f.query;
    const key = this.findRunKey();
    const fs = this.host.fullEditor;
    if (this.findTimer) {
      window.clearTimeout(this.findTimer);
      this.findTimer = null;
    }
    if (!query) {
      f.searching = false;
      f.error = '';
      f.matches = [];
      f.current = -1;
      f.totalFound = 0;
      f.truncated = false;
      f.progressText = '';
      this.lastFindKey = '';
      this.cancelHugeSearch();
      this.host.setSearch([], -1);
      updateFindBar(this);
      return;
    }
    if (f.options.regex) {
      try {
        new RegExp(query);
      } catch (err) {
        f.error = '正则表达式错误：' + errText(err);
        f.searching = false;
        f.matches = [];
        f.current = -1;
        f.totalFound = 0;
        f.truncated = false;
        f.progressText = '';
        this.lastFindKey = key;
        this.host.setSearch([], -1);
        updateFindBar(this);
        return;
      }
    }
    f.error = '';
    f.searching = true;
    this.lastFindKey = key;
    if (tab.mode === 'huge') {
      f.progressText = '正在扫描大文件…';
      f.matches = [];
      f.current = -1;
      f.totalFound = 0;
      f.truncated = false;
      updateFindBar(this);
      const jobId = `fj-${tab.id}-${++this.hugeJobSeq}`;
      this.activeHugeJob = { jobId, docId: tab.docId, tabId: tab.id };
      const opts: SearchOptions = { ...f.options };
      let res: any;
      try {
        res = await window.cj.doc.search({ docId: tab.docId, jobId, query, options: { regex: opts.regex, caseSensitive: opts.caseSensitive, wholeWord: opts.wholeWord } });
      } catch (err) {
        res = { ok: false, error: errText(err), matches: [], totalFound: 0, truncated: false };
      }
      if (seq !== this.findSeq || !this.find.open || this.activeTab !== tab) return;
      this.activeHugeJob = null;
      if (!res) return;
      if (!res.ok) {
        if (res.canceled) return;
        f.error = res.error || '大文件查找失败';
        f.searching = false;
        f.progressText = '';
        f.matches = [];
        f.current = -1;
        f.totalFound = 0;
        updateFindBar(this);
        return;
      }
      const matches: SearchMatch[] = Array.isArray(res.matches) ? res.matches.map((m: any) => ({
        startLine: m.startLine ?? m.line ?? 0, startCol: m.startCol ?? m.col ?? 0,
        endLine: m.endLine ?? m.line ?? 0, endCol: m.endCol ?? m.col ?? 0,
        preview: m.preview || '', start: m.start, end: m.end,
      })) : [];
      f.matches = matches;
      f.totalFound = Number(res.totalFound) || matches.length;
      f.truncated = !!res.truncated || f.totalFound > matches.length;
      f.searching = false;
      f.progressText = f.truncated ? '匹配较多，仅保留并显示前 5,000 处' : '';
      if (matches.length) {
        if (keepCurrent && f.current >= 0 && f.current < matches.length) {
          // 保持
        } else {
          f.current = 0;
        }
      } else {
        f.current = -1;
      }
      this.applyFindCurrent(true);
      return;
    }

    // 完整编辑通道
    if (!fs || fs.model !== tab.model) {
      f.searching = false;
      updateFindBar(this);
      return;
    }
    f.progressText = '';
    updateFindBar(this);
    const cursorBefore = { ...fs.cursor };
    const res = await searchEngine.search(fs.model.getText(), fs.model.version, query, { ...f.options }, MAX_SEARCH_RESULTS);
    if (seq !== this.findSeq || !f.open || this.activeTab !== tab || this.host.fullEditor !== fs) return;
    if (!res.ok) {
      f.error = res.error || '查找失败';
      f.searching = false;
      f.matches = [];
      f.current = -1;
      f.totalFound = 0;
      f.truncated = false;
      this.host.setSearch([], -1);
      updateFindBar(this);
      return;
    }
    const matches = res.matches || [];
    f.matches = matches;
    f.totalFound = res.totalFound || matches.length;
    f.truncated = !!res.truncated || f.totalFound > matches.length;
    f.searching = false;
    f.progressText = f.truncated ? `结果较多，共 ${fmtCount(f.totalFound)} 处，仅返回前 ${fmtCount(MAX_SEARCH_RESULTS)} 处；高亮显示前 ${fmtCount(MAX_SEARCH_HIGHLIGHT)} 处` : '';
    if (!matches.length) {
      f.current = -1;
    } else if (keepCurrent && f.current >= 0 && f.current < matches.length) {
      // 保持当前序号
    } else {
      let idx = matches.findIndex((m) => m.startLine > cursorBefore.line || (m.startLine === cursorBefore.line && m.startCol >= cursorBefore.col));
      if (idx < 0) idx = 0;
      f.current = idx;
    }
    this.applyFindCurrent(true);
  }

  private applyFindCurrent(reveal: boolean): void {
    const f = this.find;
    const highlight = f.matches.slice(0, MAX_SEARCH_HIGHLIGHT);
    const hiIdx = f.current >= 0 && f.current < highlight.length ? f.current : -1;
    this.host.setSearch(highlight, hiIdx);
    updateFindBar(this);
    if (reveal && f.current >= 0 && f.matches[f.current]) {
      const m = f.matches[f.current];
      const pos = { line: m.startLine, col: m.startCol };
      const ed = this.host.fullEditor;
      if (ed) ed.revealPos(pos, true);
      else if (this.host.hugeAdapter) this.host.hugeAdapter.scrollToLine(m.startLine);
    }
  }

  findStep(dir: number): void {
    const f = this.find;
    if (!f.open) return;
    if (!f.matches.length) {
      if (f.query && this.lastFindKey !== this.findRunKey()) void this.runFind(false);
      return;
    }
    const n = f.matches.length;
    if (f.current < 0) f.current = dir >= 0 ? 0 : n - 1;
    else f.current = (f.current + dir + n) % n;
    this.applyFindCurrent(true);
  }

  private findEnter(shift: boolean): void {
    const f = this.find;
    if (!f.open || !f.query) return;
    if (this.lastFindKey !== this.findRunKey()) {
      const fd = this.findTimer;
      if (fd) {
        window.clearTimeout(fd);
        this.findTimer = null;
      }
      void this.runFind(false);
      return;
    }
    this.findStep(shift ? -1 : 1);
  }

  toggleFindReplace(): void {
    const ed = this.host.fullEditor;
    if (!ed) {
      this.showToast('极速模式只读，无法替换', 'info');
      return;
    }
    this.find.replaceOpen = !this.find.replaceOpen;
    this.findbarHost.innerHTML = renderFindBar(this);
    const input = document.getElementById(this.find.replaceOpen ? 'replace-input' : 'find-input') as HTMLInputElement | null;
    if (input) {
      input.focus();
      if (input.id === 'find-input' && this.find.query) input.select();
    }
    updateFindBar(this);
  }

  toggleFindOption(name: 'caseSensitive' | 'wholeWord' | 'regex'): void {
    this.find.options[name] = !this.find.options[name];
    this.find.error = '';
    updateFindBar(this);
    if (this.find.query) this.scheduleFind(0);
  }

  onFindInput(kind: 'query' | 'replacement', value: string): void {
    const f = this.find;
    if (kind === 'replacement') {
      f.replacement = value;
      return;
    }
    f.query = value;
    f.error = '';
    if (!value) {
      f.matches = [];
      f.current = -1;
      f.totalFound = 0;
      f.truncated = false;
      f.searching = false;
      f.progressText = '';
      this.lastFindKey = '';
      this.findSeq++;
      this.cancelHugeSearch();
      if (this.findTimer) {
        window.clearTimeout(this.findTimer);
        this.findTimer = null;
      }
      this.host.setSearch([], -1);
      updateFindBar(this);
      return;
    }
    f.searching = true;
    f.progressText = '';
    updateFindBar(this);
    this.scheduleFind(180);
  }

  private matchedText(m: SearchMatch): string {
    const model = this.activeTab?.model;
    if (!model) return '';
    const s = model.clampPos({ line: m.startLine, col: m.startCol });
    const e = model.clampPos({ line: m.endLine, col: m.endCol });
    if (s.line === e.line) return model.lineAt(s.line).slice(s.col, e.col);
    const parts: string[] = [model.lineAt(s.line).slice(s.col)];
    for (let l = s.line + 1; l < e.line; l++) parts.push(model.lineAt(l));
    parts.push(model.lineAt(e.line).slice(0, e.col));
    return parts.join('\n');
  }

  private expandDollar(template: string, exec: RegExpExecArray): string {
    let out = '';
    for (let i = 0; i < template.length; i++) {
      const ch = template[i];
      if (ch !== '$') { out += ch; continue; }
      const next = template[i + 1];
      if (next === '$') { out += '$'; i++; }
      else if (next === '&') { out += exec[0] ?? ''; i++; }
      else if (next >= '1' && next <= '9') { out += exec[Number(next)] ?? ''; i++; }
      else if (next === '`') { out += ''; i++; }
      else { out += '$'; }
    }
    return out;
  }

  private expandReplacementForMatch(m: SearchMatch, template: string): string {
    if (!this.find.options.regex || template.indexOf('$') < 0) return template;
    try {
      const matched = this.matchedText(m);
      const flags = this.find.options.caseSensitive ? '' : 'i';
      const re = new RegExp(this.find.query, flags);
      const ex = re.exec(matched);
      if (ex) return this.expandDollar(template, ex);
    } catch { /* 保底按字面处理 */ }
    return template;
  }

  private isReplacing = false;

  private findReplaceOne(): void {
    const ed = this.host.fullEditor;
    const f = this.find;
    if (!ed) {
      this.showToast('极速模式只读，无法替换', 'info');
      return;
    }
    if (f.searching) return;
    const m = f.current >= 0 ? f.matches[f.current] : null;
    if (!m) {
      this.showToast('没有可替换的命中', 'info');
      return;
    }
    const replacement = this.expandReplacementForMatch(m, f.replacement);
    this.isReplacing = true;
    try {
      ed.applyReplacement({ line: m.startLine, col: m.startCol }, { line: m.endLine, col: m.endCol }, replacement, 'bulk');
    } finally {
      this.isReplacing = false;
    }
    this.find.current = -1;
    this.scheduleFind(0);
  }

  private findReplaceAll(): void {
    const ed = this.host.fullEditor;
    const tab = this.activeTab;
    const f = this.find;
    if (!ed || !tab || !tab.model) {
      this.showToast('极速模式只读，无法替换', 'info');
      return;
    }
    if (f.searching) return;
    const matches = f.matches.slice();
    if (!matches.length) {
      this.showToast('没有可替换的命中', 'info');
      return;
    }
    const template = f.replacement;
    const edits = matches.map((m) => ({
      startLine: m.startLine, startCol: m.startCol, endLine: m.endLine, endCol: m.endCol,
      replacement: this.expandReplacementForMatch(m, template),
    }));
    const cursor = { ...ed.cursor };
    this.isReplacing = true;
    try {
      tab.model.applyEditsGrouped(edits, cursor, cursor);
    } finally {
      this.isReplacing = false;
    }
    ed.setCursor(cursor, false);
    ed.notifyModelBulkChange(cursor);
    const rest = f.totalFound > matches.length;
    this.showToast(`已替换 ${matches.length} 处${rest ? `（剩余 ${f.totalFound - matches.length} 处超出单次上限，未替换）` : ''}`, 'ok');
    this.find.current = -1;
    this.scheduleFind(0);
  }

  // ============================================================
  // 跳转到行
  // ============================================================

  openGotoLine(): void {
    const tab = this.activeTab;
    if (!tab) return;
    this.closePopover();
    let rangeText = '';
    let hint = '';
    if (tab.mode === 'full' && tab.model) {
      rangeText = `1 – ${tab.model.lineCount}`;
      hint = `当前第 ${tab.model.clampPos(tab.cursor).line + 1} 行`;
    } else {
      rangeText = tab.hugeIndexed ? `1 – ${tab.hugeTotalLines}` : '索引建立后按行精确跳转';
      hint = tab.hugeIndexed ? `当前约第 ${this.host.hugeAdapter?.getApproxTopLine() ? this.host.hugeAdapter.getApproxTopLine() + 1 : 1} 行` : '索引建立前输入的行号会在索引完成后自动跳转';
    }
    this.gotoState = { value: '', rangeText, error: '', hint, canConfirm: false, tabId: tab.id };
    this.renderOverlayRoot();
    const input = document.getElementById('goto-input') as HTMLInputElement | null;
    if (input) {
      input.focus();
      input.select();
    }
  }

  closeGoto(): void {
    if (!this.gotoState) return;
    this.gotoState = null;
    this.renderOverlayRoot();
  }

  onGotoInput(value: string): void {
    const g = this.gotoState;
    if (!g) return;
    g.value = value;
    const tab = this.tabs.find((t) => t.id === g.tabId);
    const raw = value.trim();
    if (!raw) {
      g.error = ''; g.hint = tab?.mode === 'huge' && !tab.hugeIndexed ? '索引建立前输入的行号会在索引完成后自动跳转' : ''; g.canConfirm = false;
    } else if (!/^\d+$/.test(raw)) {
      g.error = '请输入正整数行号'; g.canConfirm = false;
    } else {
      const n = Number(raw);
      if (n < 1) {
        g.error = '行号需从 1 开始'; g.canConfirm = false;
      } else if (tab && tab.mode === 'full' && tab.model && n > tab.model.lineCount) {
        g.error = `行号需在 1 – ${tab.model.lineCount} 之间`; g.canConfirm = false;
      } else if (tab && tab.mode === 'huge' && tab.hugeIndexed && n > tab.hugeTotalLines) {
        g.error = `行号需在 1 – ${tab.hugeTotalLines} 之间`; g.canConfirm = false;
      } else {
        g.error = '';
        g.hint = tab?.mode === 'huge' && !tab.hugeIndexed ? '行索引完成后将自动跳转到该行' : '';
        g.canConfirm = true;
      }
    }
    this.updateGotoUi();
  }

  private updateGotoUi(): void {
    const g = this.gotoState;
    if (!g) return;
    const pop = document.querySelector('.goto-pop');
    if (!pop) return;
    const msg = pop.querySelector('.goto-msg') as HTMLElement | null;
    if (msg) {
      msg.textContent = g.error || g.hint || '';
      msg.classList.toggle('is-error', !!g.error);
    }
    const btn = pop.querySelector('[data-action="goto.confirm"]') as HTMLButtonElement | null;
    if (btn) btn.disabled = !g.canConfirm;
  }

  confirmGotoLine(): void {
    const g = this.gotoState;
    if (!g) return;
    if (!g.canConfirm) {
      this.updateGotoUi();
      return;
    }
    const n = Number(g.value.trim());
    const tab = this.tabs.find((t) => t.id === g.tabId);
    this.gotoState = null;
    this.renderOverlayRoot();
    if (!tab || tab.id !== this.activeId) return;
    if (tab.mode === 'huge') {
      this.host.hugeAdapter?.scrollToLine(n - 1);
      if (!tab.hugeIndexed) this.showToast(`行索引建立后将自动跳转到第 ${n} 行`, 'info');
      this.host.focus();
    } else {
      this.host.fullEditor?.gotoLine(n - 1);
    }
  }

  // ============================================================
  // 弹层、命令面板、设置等
  // ============================================================

  getCommand(id: string): Command | undefined {
    return this.commandIndex.get(id);
  }

  commandEnabled(id: string): boolean {
    const c = this.commandIndex.get(id);
    if (!c) return false;
    return c.enabled ? !!c.enabled() : true;
  }

  commandDisabledReason(id: string): string {
    const c = this.commandIndex.get(id);
    if (!c) return '当前不可用';
    return c.disabledReason ? c.disabledReason() : '当前不可用';
  }

  async runCommand(id: string): Promise<boolean> {
    const cmd = this.commandIndex.get(id);
    if (!cmd) return false;
    if (this.popover) this.closePopover();
    if (cmd.enabled && !cmd.enabled()) {
      this.showToast(cmd.disabledReason ? cmd.disabledReason() : '当前不可用', 'info');
      return false;
    }
    try {
      await cmd.run();
      return true;
    } catch (err) {
      this.showToast(errText(err), 'error');
      return false;
    }
  }

  isOverlayOpen(): boolean {
    return !!(this.overlay || this.modal || this.gotoState);
  }

  private renderOverlayRoot(): void {
    this.overlayRoot.innerHTML = renderPalette(this) + renderModal(this) + renderGotoLine(this);
  }

  private renderPopoverRoot(): void {
    this.popoverRoot.innerHTML = renderPopover(this);
  }

  openPalette(): void {
    this.closePopover();
    this.closeGoto();
    this.modal = null;
    this.paletteReturnFocus = document.activeElement as HTMLElement | null;
    this.overlay = 'palette';
    this.overlayQuery = '';
    this.overlayIndex = 0;
    this.rebuildPaletteItems();
    this.renderOverlayRoot();
    const input = document.getElementById('palette-input') as HTMLInputElement | null;
    if (input) input.focus();
  }

  openQuickOpen(): void {
    this.closePopover();
    this.closeGoto();
    this.modal = null;
    this.paletteReturnFocus = document.activeElement as HTMLElement | null;
    this.overlay = 'quickopen';
    this.overlayQuery = '';
    this.overlayIndex = 0;
    this.rebuildPaletteItems();
    this.renderOverlayRoot();
    const input = document.getElementById('palette-input') as HTMLInputElement | null;
    if (input) input.focus();
  }

  private rebuildPaletteItems(): void {
    const q = this.overlayQuery.trim();
    let items: PaletteItem[] = [];
    if (this.overlay === 'palette') {
      for (const c of this.commands) {
        const haystack = `${c.title} ${c.group} ${c.keywords || ''} ${c.id}`;
        if (!fuzzyMatch(haystack, q)) continue;
        const enabled = c.enabled ? !!c.enabled() : true;
        items.push({
          kind: 'command', title: c.title, group: c.group, shortcut: c.shortcut,
          icon: c.icon, value: c.id, disabled: !enabled,
          hint: !enabled ? (c.disabledReason ? c.disabledReason() : '当前不可用') : undefined,
        });
      }
      items = items.slice(0, 120);
      let lastGroup = '';
      for (const it of items) {
        if (it.group !== lastGroup) {
          it.groupStart = true;
          lastGroup = it.group || '';
        }
      }
    } else {
      const openIds = new Set<string>();
      this.tabs.forEach((t, i) => {
        openIds.add(t.id);
        itemLoop: {
          const hay = `${t.name} ${t.path || ''} 已打开`;
          if (q && !fuzzyMatch(hay, q)) break itemLoop;
          items.push({
            kind: 'tab', title: t.name, hint: t.path ? shortPath(t.path, 50) : '未保存的草稿', icon: 'fileText',
            value: t.id, shortcut: i < 9 ? `Ctrl+${i + 1}` : undefined,
          });
        }
      });
      const openPaths = new Set(this.tabs.map((t) => (t.path ? t.path.toLowerCase() : '')).filter(Boolean));
      for (const r of this.recents) {
        if (openPaths.has(r.path.toLowerCase())) continue;
        if (q && !fuzzyMatch(`${r.name} ${r.path} 最近`, q)) continue;
        items.push({
          kind: 'file', title: r.name, hint: shortPath(r.path, 50), icon: getLang(this.languageForPath(r.path)).preview ? 'bookOpen' : 'fileText',
          value: r.path, shortcut: undefined,
        });
      }
      if (!q || fuzzyMatch('打开文件 open file', q)) {
        items.push({ kind: 'command', title: '打开文件…', hint: '从本机选择一个或多个文本文件', icon: 'folderOpen', value: 'file.open' });
      }
    }
    this.overlayItems = items;
    if (!items.length) this.overlayIndex = 0;
    else this.overlayIndex = Math.max(0, Math.min(items.length - 1, this.overlayIndex));
  }

  onPaletteQuery(value: string): void {
    this.overlayQuery = value;
    this.overlayIndex = 0;
    this.rebuildPaletteItems();
    updatePaletteList(this);
  }

  movePalette(delta: number): void {
    const items = this.overlayItems;
    if (!items.length) return;
    const shown = Math.min(items.length, 60);
    this.overlayIndex = (this.overlayIndex + delta + shown) % shown;
    syncPaletteActive(this);
  }

  pickPaletteIndex(idx: number): void {
    const item = this.overlayItems[idx];
    if (!item) return;
    if (item.disabled) {
      this.showToast(item.hint || '当前不可用', 'info');
      return;
    }
    this.closeOverlay(true);
    if (item.kind === 'command') {
      void this.runCommand(item.value);
    } else if (item.kind === 'tab') {
      this.activateTab(item.value);
    } else if (item.kind === 'file') {
      void this.openPath(item.value);
    }
  }

  closeOverlay(focusBack = true): void {
    if (!this.overlay) return;
    this.overlay = null;
    this.overlayQuery = '';
    this.overlayIndex = 0;
    this.overlayItems = [];
    this.renderOverlayRoot();
    if (focusBack && !this.modal && !this.gotoState) this.focusEditor();
  }

  // ---------- 模态 ----------

  private showModal(modal: ModalState): void {
    if (this.overlay) {
      this.overlay = null;
      this.overlayItems = [];
      this.overlayQuery = '';
    }
    this.closePopover();
    this.closeGoto();
    this.modal = modal;
    this.renderOverlayRoot();
    this.focusModalFirst();
  }

  private focusModalFirst(): void {
    window.requestAnimationFrame(() => {
      const modal = document.querySelector('.modal') as HTMLElement | null;
      if (!modal) return;
      if (this.modal?.type === 'confirm') {
        const primary = modal.querySelector('.confirm-actions .btn-primary') as HTMLElement | null;
        const cancel = modal.querySelector('.confirm-actions .btn-ghost') as HTMLElement | null;
        (primary || cancel || modal.querySelector('button'))?.focus();
        return;
      }
      const navActive = modal.querySelector('.settings-nav .is-active') as HTMLElement | null;
      const first = navActive || modal.querySelector('.modal-head .icon-btn') as HTMLElement | null || modal.querySelector('button') as HTMLElement | null;
      first?.focus();
    });
  }

  openSettings(section?: string): void {
    if (section) this.settingsSection = section;
    this.showModal({ type: 'settings' });
    this.updateStatusHost();
  }

  openShortcuts(): void {
    this.showModal({ type: 'shortcuts' });
  }

  openAbout(): void {
    this.showModal({ type: 'about' });
  }

  closeModal(): void {
    if (!this.modal) return;
    this.modal = null;
    this.renderOverlayRoot();
    if (!this.overlay && !this.gotoState) this.focusEditor();
  }

  setSettingsSection(section: string): void {
    if (!['appearance', 'editor', 'writing', 'about'].includes(section)) return;
    this.settingsSection = section;
    this.renderOverlayRoot();
    this.refocusSettingsControl(`.settings-nav [data-section="${section}"]`);
  }

  showConfirm(confirm: ConfirmState): void {
    const prevModal = this.modal;
    // 若已有确认框在等用户选择，则把新确认排队到当前选择之后（简化：直接替换未处理的旧确认）
    if (prevModal && prevModal.type === 'confirm' && prevModal.confirm.tag === confirm.tag) return;
    this.showModal({ type: 'confirm', confirm });
  }

  private defaultConfirmIndex(): number {
    if (!this.modal || this.modal.type !== 'confirm') return -1;
    const btns = this.modal.confirm.buttons;
    let idx = btns.findIndex((b) => b.kind === 'primary');
    if (idx < 0) idx = btns.findIndex((b) => b.kind !== 'ghost' && b.kind !== 'danger');
    return idx;
  }

  private chooseConfirm(idx: number): void {
    if (!this.modal || this.modal.type !== 'confirm') return;
    const btn = this.modal.confirm.buttons[idx];
    if (!btn) return;
    const cb = btn.onClick;
    this.modal = null;
    this.renderOverlayRoot();
    if (cb) {
      try { cb(); } catch (err) { this.showToast(errText(err), 'error'); }
    } else {
      this.focusEditor();
    }
  }

  private cancelConfirm(): void {
    if (!this.modal || this.modal.type !== 'confirm') return;
    const btns = this.modal.confirm.buttons;
    let idx = btns.findIndex((b) => b.value === 'cancel');
    if (idx < 0) idx = btns.findIndex((b) => b.kind === 'ghost');
    if (idx >= 0) this.chooseConfirm(idx);
    else this.closeModal();
  }

  // ---------- 弹出小面板 ----------

  openPopover(type: 'theme' | 'tools' | 'encoding', anchor?: HTMLElement | null): void {
    if (this.popover && this.popover.type === type) {
      this.closePopover();
      return;
    }
    let el: HTMLElement | null = anchor || null;
    if (!el && document.activeElement && document.activeElement.closest) {
      el = document.activeElement.closest('[data-action]') as HTMLElement | null;
    }
    const sizes: Record<string, { w: number; h: number }> = { theme: { w: 276, h: 420 }, tools: { w: 316, h: 560 }, encoding: { w: 252, h: 420 } };
    const size = sizes[type];
    let x = 12, y = 64;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        x = r.right - size.w;
        y = r.bottom + 8;
        if (y + size.h > window.innerHeight - 10) y = Math.max(10, r.top - size.h - 8);
      }
    }
    x = clamp(x, 10, Math.max(10, window.innerWidth - size.w - 10));
    y = clamp(y, 10, Math.max(10, window.innerHeight - 120));
    this.popover = { type, x: Math.round(x), y: Math.round(y) };
    this.renderPopoverRoot();
  }

  closePopover(): void {
    if (!this.popover) return;
    this.popover = null;
    this.popoverRoot.innerHTML = '';
  }

  // ---------- 状态栏动作 ----------

  toggleEol(): void {
    const tab = this.activeTab;
    if (!tab) return;
    if (tab.mode !== 'full') {
      this.showToast('极速模式只读，不能切换换行风格', 'info');
      return;
    }
    tab.eol = tab.eol === 'LF' ? 'CRLF' : 'LF';
    tab.dirty = true;
    this.refreshDirtyUI();
    this.updateStatusHost();
    this.saveSessionSoon();
    this.showToast(`换行风格已切换为 ${tab.eol}，保存时生效`, 'ok');
  }

  changeEncoding(enc: EncodingId): void {
    const tab = this.activeTab;
    if (!tab || tab.encoding === enc) return;
    if (!tab.path) {
      tab.encoding = enc;
      this.refreshDirtyUI();
      this.updateStatusHost();
      this.saveSessionSoon();
      this.showToast(`编码已设为 ${ENCODING_NAMES[enc] || enc}，保存时使用`, 'ok');
      return;
    }
    const doChange = async (): Promise<void> => {
      const current = this.tabs.find((t) => t.id === tab.id);
      if (!current || !current.path) return;
      if (current.mode === 'huge') {
        const view = { cursor: { ...current.cursor }, anchor: null, scrollTopRow: current.scrollTopRow, wrap: current.wrap };
        this.closeFindSilent();
        const result = await this.openPath(current.path, { encoding: enc, forceNew: true, replaceTabId: current.id, preserveView: view, activate: true, focus: true });
        if (result) this.showToast(`已按 ${ENCODING_NAMES[enc] || enc} 重新读取`, 'ok');
        return;
      }
      try {
        const res = await window.cj.doc.readEncoding({ path: current.path, encoding: enc });
        current.encoding = res.encoding;
        current.eol = res.eol;
        current.size = res.size;
        current.model = new TextModel(res.text);
        current.savedVersion = 0;
        current.dirty = false;
        current.draft = false;
        current.savedAt = Date.now();
        current.cursor = { line: 0, col: 0 };
        current.anchor = null;
        current.scrollTopRow = 0;
        current.language = detectLanguage(current.name, current.model.lineAt(0).slice(0, 200));
        this.metricsCache.delete(current.id);
        this.tabBaseWords.delete(current.id);
        this.closeFindSilent();
        this.previewCache = null;
        this.updateOutlineNow();
        this.renderChrome();
        this.mountActive();
        this.ensureBaseWords(current);
        this.updateStatusHost();
        this.showToast(`已按 ${ENCODING_NAMES[res.encoding] || res.encoding} 重新读取`, 'ok');
      } catch (err) {
        this.showToast('按新编码读取失败：' + errText(err), 'error');
      }
    };
    if (this.isTabDirty(tab)) {
      this.showConfirm({
        tag: 'encoding-' + tab.id,
        title: '按新编码重新读取？',
        message: `将按「${ENCODING_NAMES[enc] || enc}」重新读取磁盘文件，当前未保存的修改会被丢弃。`,
        buttons: [
          { label: '取消', kind: 'ghost', value: 'cancel' },
          { label: '重新读取', kind: 'primary', value: 'ok', onClick: () => { void doChange(); } },
        ],
      });
      return;
    }
    void doChange();
  }

  // ============================================================
  // 窗口关闭
  // ============================================================

  private async handleBeforeClose(): Promise<void> {
    if (this.closingForced) return;
    if (this.modal && this.modal.type === 'confirm' && this.modal.confirm.tag === 'beforeClose') return;
    const dirtyTabs = this.tabs.filter((t) => this.isTabDirty(t));
    if (!dirtyTabs.length) {
      await this.exitApp(null);
      return;
    }
    const names = dirtyTabs.slice(0, 3).map((t) => t.name).join('、') + (dirtyTabs.length > 3 ? ' 等' : '');
    this.showConfirm({
      tag: 'beforeClose',
      title: '还有未保存的修改',
      message: `还有 ${dirtyTabs.length} 个文档尚未保存：${names}。仍要退出吗？`,
      detail: '选择「退出」会把未保存的内容写入本机草稿，下次启动时自动恢复；也可以取消后回到纸面保存。',
      buttons: [
        { label: '取消', kind: 'ghost', value: 'cancel', onClick: () => this.focusEditor() },
        { label: '退出', kind: 'primary', value: 'exit', onClick: () => { void this.exitApp(dirtyTabs); } },
      ],
    });
  }

  private async exitApp(dirtyTabs: DocTab[] | null): Promise<void> {
    if (this.closingForced) return;
    this.closingForced = true;
    try {
      this.captureActiveView();
      if (dirtyTabs) {
        for (const t of dirtyTabs) {
          if (t.mode === 'full' && t.model && this.isTabDirty(t)) {
            try {
              await window.cj.store.saveDraft(t.id, t.model.getText());
              t.draft = true;
              t.savedAt = t.savedAt || null;
            } catch { /* 草稿失败不阻止退出 */ }
          }
        }
      }
      await this.saveSessionNow();
    } catch { /* ignore */ }
    try {
      await window.cj.win.forceClose();
    } catch {
      this.closingForced = false;
    }
  }

  // ============================================================
  // 会话与草稿落盘
  // ============================================================

  private buildSession(): Session {
    const tabs: SessionTab[] = this.tabs.slice(0, 40).map((t) => ({
      id: t.id,
      path: t.path,
      name: t.name,
      dirty: this.isTabDirty(t),
      encoding: t.encoding,
      eol: t.eol,
      language: t.language,
      wrap: !!t.wrap,
      previewOpen: !!t.previewOpen,
      cursor: { line: Math.max(0, t.cursor?.line || 0), col: Math.max(0, t.cursor?.col || 0) },
      scrollTopRow: Math.max(0, Math.round(t.scrollTopRow || 0)),
      draft: !!t.draft,
      savedAt: t.savedAt || null,
    }));
    return {
      version: 1,
      activeTabId: this.activeId,
      sidebarTab: this.sidebarTab,
      sidebarCollapsed: this.sidebarCollapsed,
      tabs,
    };
  }

  private async saveSessionNow(): Promise<void> {
    if (this.host.tab) this.host.captureViewState();
    try {
      await window.cj.store.saveSession(this.buildSession());
    } catch { /* 忽略会话保存错误 */ }
  }

  private saveSessionSoon(): void {
    if (this.sessionTimer) window.clearTimeout(this.sessionTimer);
    this.sessionTimer = window.setTimeout(() => {
      this.sessionTimer = null;
      void this.saveSessionNow();
    }, 350);
  }

  private async draftTick(): Promise<void> {
    if (this.draftBusy || !this.settings.autoSaveDraft) return;
    const now = Date.now();
    const candidates = this.tabs.filter((t) => {
      if (t.mode !== 'full' || !t.model || !this.isTabDirty(t)) return false;
      const lastEdit = this.lastEditAt.get(t.id) || 0;
      const lastDraft = this.lastDraftAt.get(t.id) || 0;
      return lastEdit > 0 && now - lastEdit >= 1200 && now - lastDraft >= 4000;
    });
    if (!candidates.length) return;
    this.draftBusy = true;
    let changed = false;
    try {
      for (const tab of candidates) {
        if (!tab.model) continue;
        try {
          await window.cj.store.saveDraft(tab.id, tab.model.getText());
          tab.draft = true;
          this.lastDraftAt.set(tab.id, Date.now());
          changed = true;
        } catch {
          this.statusMessage = '草稿保存失败';
          this.updateStatusHost();
        }
      }
    } finally {
      this.draftBusy = false;
    }
    if (changed) this.saveSessionSoon();
  }

  // ============================================================
  // 渲染（Chrome）
  // ============================================================

  renderChrome(): void {
    const tab = this.activeTab;
    this.titlebarHost.innerHTML = renderTitleBar(this);
    this.toolbarHost.innerHTML = renderToolbar(this);
    this.sidebarHost.innerHTML = renderSidebar(this);
    this.updatePaperHead();
    this.statusbarHost.innerHTML = renderStatusBar(this);

    this.editorCard.classList.toggle('is-welcome', !tab);
    this.editorStage.classList.toggle('has-preview', !!tab && tab.previewOpen);
    this.shell.classList.toggle('focus-mode', this.focusMode);
    this.root.classList.toggle('focus-mode', this.focusMode);
    this.shell.classList.toggle('sidebar-collapsed', this.sidebarCollapsed);

    if (!tab) {
      this.welcomeHost.innerHTML = renderWelcome(this);
      this.findbarHost.innerHTML = '';
    } else {
      this.welcomeHost.innerHTML = '';
    }

    // 查找条：已存在则不重建（避免打断输入），仅同步状态
    if (!this.find.open) {
      this.findbarHost.innerHTML = '';
    } else if (!document.getElementById('findbar')) {
      this.findbarHost.innerHTML = renderFindBar(this);
    } else {
      updateFindBar(this);
    }

    // 预览面板
    this.previewHost.innerHTML = tab && tab.previewOpen ? renderPreviewPane(this) : '';
    if (tab && tab.previewOpen) {
      this.previewHost.style.width = `${(this.previewRatio * 100).toFixed(2)}%`;
    } else {
      this.previewHost.style.width = '';
    }

    this.scrollActiveTabIntoView();
  }

  private updatePaperHead(): void {
    this.paperHeadHost.innerHTML = this.activeTab ? renderPaperHeader(this) : '';
  }

  refreshToolbar(): void {
    this.toolbarHost.innerHTML = renderToolbar(this);
  }

  private refreshTitlebar(): void {
    this.titlebarHost.innerHTML = renderTitleBar(this);
    this.scrollActiveTabIntoView();
  }

  private scrollActiveTabIntoView(): void {
    const tabsEl = document.getElementById('tabs');
    const act = document.querySelector('.tab.is-active') as HTMLElement | null;
    if (!tabsEl || !act) return;
    const left = act.offsetLeft;
    const right = left + act.offsetWidth;
    if (left < tabsEl.scrollLeft + 6) tabsEl.scrollLeft = Math.max(0, left - 10);
    else if (right > tabsEl.scrollLeft + tabsEl.clientWidth - 6) tabsEl.scrollLeft = right - tabsEl.clientWidth + 10;
  }

  defaultSaveHint(): string {
    const tab = this.activeTab;
    if (!tab) return '就绪 · 本地优先';
    if (tab.mode === 'huge') {
      if (tab.hugeIndexed) return `极速模式 · 已索引 ${fmtCount(tab.hugeTotalLines)} 行`;
      return `正在建立行索引 ${Math.round((tab.hugeProgress || 0) * 100)}% · 可按比例浏览`;
    }
    if (tab.dirty) return tab.draft ? '草稿已自动保存 · 尚未写入原文件' : '有未保存的修改';
    if (tab.savedAt) return `已保存 ${fmtClock(tab.savedAt)}`;
    if (tab.path) return '已就绪';
    return '就绪 · 本地编辑';
  }

  getStatusSnapshot(): StatusSnapshot {
    const tab = this.activeTab;
    if (!tab) {
      return { hasTab: false, mode: 'none', hugeIndexed: false, hugeProgress: 0, line: 0, col: 0, selected: 0, words: 0, lines: 0, zoomPct: Math.round((this.settings.fontSize / 17) * 100), scrollPct: 0 };
    }
    let line = tab.cursor?.line || 0;
    let col = tab.cursor?.col || 0;
    let selected = 0;
    let words = 0;
    let lines = 0;
    if (tab.mode === 'full' && tab.model) {
      const ed = this.host.fullEditor;
      if (ed) {
        line = ed.cursor.line;
        col = ed.cursor.col;
        selected = this.selectionLength(ed, tab);
      }
      const m = this.getMetrics(tab);
      words = m.words;
      lines = tab.model.lineCount;
    } else {
      const ad = this.host.hugeAdapter;
      if (ad) line = ad.getApproxTopLine();
      col = 0;
      selected = 0;
      words = tab.hugeIndexed ? tab.hugeCharCount : 0;
      lines = tab.hugeIndexed ? tab.hugeTotalLines : tab.hugeEstLines;
    }
    const ed = this.host.fullEditor;
    const ad = this.host.hugeAdapter;
    const scrollPct = ed ? ed.getScrollFraction() : ad ? ad.getScrollFraction() : 0;
    return {
      hasTab: true,
      mode: tab.mode,
      hugeIndexed: tab.hugeIndexed,
      hugeProgress: tab.hugeProgress || 0,
      line: line + 1,
      col: col + 1,
      selected,
      words,
      lines,
      zoomPct: Math.round((this.settings.fontSize / 17) * 100),
      scrollPct,
    };
  }

  private selectionLength(ed: VirtualEditor, tab: DocTab): number {
    const r = ed.getSelectionRange();
    if (!r || !tab.model) return 0;
    if (r.start.line === r.end.line) return Math.max(0, r.end.col - r.start.col);
    const lines = tab.model.lines;
    if (r.end.line - r.start.line > 20000) {
      // 超大选区：避免每次光标事件都遍历数万行，按行数估算下限
      let n = Math.max(0, lines[r.start.line].length - r.start.col);
      for (let l = r.start.line + 1; l < r.start.line + 200; l++) n += lines[l].length + 1;
      return n;
    }
    let n = Math.max(0, lines[r.start.line].length - r.start.col);
    for (let l = r.start.line + 1; l < r.end.line; l++) n += lines[l].length + 1;
    n += r.end.col;
    return n;
  }

  updateStatusHost(): void {
    if (this.statusRaf) {
      cancelAnimationFrame(this.statusRaf);
      this.statusRaf = 0;
    }
    this.statusbarHost.innerHTML = renderStatusBar(this);
  }

  private scheduleStatus(): void {
    if (this.statusRaf) return;
    this.statusRaf = requestAnimationFrame(() => {
      this.statusRaf = 0;
      this.statusbarHost.innerHTML = renderStatusBar(this);
    });
  }

  showToast(message: string, kind: 'info' | 'ok' | 'error' = 'info', ms?: number): void {
    showToast(message, kind, ms);
  }

  // ============================================================
  // 事件绑定
  // ============================================================

  private bindGlobalEvents(): void {
    document.addEventListener('click', (e) => this.onDocumentClick(e));
    document.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      const tabEl = (e.target as HTMLElement).closest('.tab') as HTMLElement | null;
      if (tabEl && tabEl.dataset.tabId) {
        e.preventDefault();
        this.closeTab(tabEl.dataset.tabId);
      }
    });
    document.addEventListener('dblclick', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('#titlebar-host') && !target.closest('.tab,.brand,button,.title-actions,.tab-new')) {
        void window.cj.win.toggleMaximize();
      }
    });
    document.addEventListener('input', (e) => this.onDocumentInput(e));
    document.addEventListener('change', (e) => this.onDocumentChange(e));
    document.addEventListener('keydown', (e) => this.onDocumentKeyDown(e));
    window.addEventListener('resize', () => { if (this.popover) this.closePopover(); });
    window.addEventListener('dragover', (e) => {
      if (!e.dataTransfer) return;
      if (Array.from(e.dataTransfer.types || []).includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });
    window.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      this.dragDepth++;
      this.dropOverlay.classList.add('is-active');
      this.dropOverlay.setAttribute('aria-hidden', 'false');
    });
    window.addEventListener('dragleave', (e) => {
      if (!e.dataTransfer) return;
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (this.dragDepth === 0) {
        this.dropOverlay.classList.remove('is-active');
        this.dropOverlay.setAttribute('aria-hidden', 'true');
      }
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dragDepth = 0;
      this.dropOverlay.classList.remove('is-active');
      this.dropOverlay.setAttribute('aria-hidden', 'true');
      const files = e.dataTransfer ? Array.from(e.dataTransfer.files || []) : [];
      const paths = files.map((f) => {
        try { return window.cj.getPathForFile(f); } catch { return ''; }
      }).filter(Boolean);
      if (paths.length) {
        void this.openPaths(paths);
      } else {
        const text = e.dataTransfer ? e.dataTransfer.getData('text/plain') : '';
        if (text && this.activeTab?.mode === 'full') {
          const ed = this.host.fullEditor;
          if (ed) ed.insertText(text);
        }
      }
    });
  }

  private onDocumentClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    if (!target || !target.closest) return;

    // 预览中的链接：拦截，避免离开本地页面
    const link = target.closest('.preview-body a[href]') as HTMLAnchorElement | null;
    if (link) {
      e.preventDefault();
      this.showToast('已拦截外部链接（川笺本地优先，不打开网页）', 'info');
      return;
    }

    if (target.id === 'modal-backdrop') {
      if (this.modal?.type === 'confirm') this.cancelConfirm();
      else this.closeModal();
      return;
    }
    if (target.id === 'goto-backdrop') {
      this.closeGoto();
      this.focusEditor();
      return;
    }
    if (target.id === 'palette-backdrop') {
      this.closeOverlay(true);
      return;
    }

    const winEl = target.closest('[data-win]') as HTMLElement | null;
    if (winEl) {
      e.preventDefault();
      const act = winEl.dataset.win;
      if (act === 'minimize') void window.cj.win.minimize();
      else if (act === 'maximize') void window.cj.win.toggleMaximize();
      else if (act === 'close') void window.cj.win.close();
      return;
    }

    const actEl = target.closest('[data-action]') as HTMLElement | null;
    if (!actEl || (actEl as HTMLButtonElement).disabled) return;
    const action = actEl.dataset.action || '';
    if (!action) return;
    this.handleAction(action, actEl, e);
  }

  private handleAction(action: string, el: HTMLElement, e: MouseEvent): void {
    // 命令注册表中的 ID 优先
    if (this.commandIndex.has(action)) {
      if (action === 'edit.undo' || action === 'edit.redo' || action === 'edit.copy' || action === 'edit.cut' || action === 'edit.paste' || action === 'edit.selectAll') {
        if (this.find.open && this.activeTab) { /* 命令作用于编辑器，无需关闭查找条 */ }
      }
      void this.runCommand(action);
      return;
    }
    switch (action) {
      case 'popover.theme': this.openPopover('theme', el); break;
      case 'popover.tools': this.openPopover('tools', el); break;
      case 'popover.close': this.closePopover(); break;
      case 'theme.pick': {
        const id = el.dataset.id as ThemeId;
        this.closePopover();
        this.setTheme(id);
        this.focusEditor();
        break;
      }
      case 'tab.activate': {
        const id = el.dataset.tabId || '';
        if (id) this.activateTab(id);
        break;
      }
      case 'tab.close': {
        e.stopPropagation();
        const id = el.dataset.tabId || '';
        if (id) this.closeTab(id);
        break;
      }
      case 'sidebar.tab': {
        const t = el.dataset.tab === 'outline' ? 'outline' : 'files';
        this.sidebarTab = t;
        this.sidebarHost.innerHTML = renderSidebar(this);
        this.saveSessionSoon();
        break;
      }
      case 'recent.open': {
        const p = el.dataset.path || '';
        if (p) void this.openPath(p);
        break;
      }
      case 'recent.remove': {
        e.stopPropagation();
        const p = el.dataset.path || '';
        if (p) void this.removeRecent(p);
        break;
      }
      case 'recents.clear': void this.clearRecents(); break;
      case 'outline.jump': {
        const line = Number(el.dataset.line) || 0;
        const ed = this.host.fullEditor;
        if (ed) {
          ed.gotoLine(line);
          this.focusEditor();
        } else if (this.host.hugeAdapter) {
          this.host.hugeAdapter.scrollToLine(line);
          this.showToast('极速模式暂不生成大纲', 'info');
        }
        break;
      }
      case 'preview.close': this.togglePreview(); break;
      case 'palette.pick': {
        const idx = Number(el.dataset.idx);
        if (Number.isFinite(idx)) this.pickPaletteIndex(idx);
        break;
      }
      case 'modal.close': this.closeModal(); break;
      case 'settings.section': this.setSettingsSection(el.dataset.section || 'appearance'); break;
      case 'settings.theme': this.setTheme(el.dataset.id as ThemeId, { keepModal: true }); break;
      case 'settings.toggle': this.settingsToggle(el.dataset.key || ''); break;
      case 'settings.choose': this.settingsChoose(el.dataset.key || '', el.dataset.value || ''); break;
      case 'find.close': this.closeFind(true); break;
      case 'find.prev': this.findStep(-1); break;
      case 'find.next': this.findStep(1); break;
      case 'find.toggleReplace': this.toggleFindReplace(); break;
      case 'find.toggleCase': this.toggleFindOption('caseSensitive'); break;
      case 'find.toggleWord': this.toggleFindOption('wholeWord'); break;
      case 'find.toggleRegex': this.toggleFindOption('regex'); break;
      case 'find.replaceOne': this.findReplaceOne(); break;
      case 'find.replaceAll': this.findReplaceAll(); break;
      case 'status.encoding': this.openPopover('encoding', el); break;
      case 'status.encoding.pick': {
        const enc = (el.dataset.encoding || 'utf8') as EncodingId;
        this.closePopover();
        this.changeEncoding(enc);
        break;
      }
      case 'status.eol': this.toggleEol(); break;
      case 'goto.confirm': this.confirmGotoLine(); break;
      case 'confirm.choose': {
        const idx = Number(el.dataset.idx);
        if (Number.isFinite(idx)) this.chooseConfirm(idx);
        break;
      }
      default: break;
    }
  }

  private onDocumentInput(e: Event): void {
    const target = e.target as HTMLElement;
    if (!target) return;
    if (target.id === 'palette-input') {
      this.onPaletteQuery((target as HTMLInputElement).value);
      return;
    }
    const findKind = (target as HTMLElement).dataset?.find;
    if (findKind === 'query' || findKind === 'replacement') {
      this.onFindInput(findKind, (target as HTMLInputElement).value);
      return;
    }
    if (target.id === 'goto-input') {
      this.onGotoInput((target as HTMLInputElement).value);
      return;
    }
    const setting = (target as HTMLElement).dataset?.setting;
    if (setting) {
      this.onSettingInput(setting, (target as HTMLInputElement).value);
    }
  }

  private onDocumentChange(e: Event): void {
    const target = e.target as HTMLElement;
    const setting = target?.dataset?.setting;
    if (setting) this.onSettingCommit(setting, (target as HTMLInputElement).value);
  }

  private onDocumentKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    const composing = e.isComposing || e.keyCode === 229;

    if (e.key === 'Escape') {
      if (this.handleEscape()) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }

    if (this.overlay === 'palette' || this.overlay === 'quickopen') {
      if (composing) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); this.movePalette(1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); this.movePalette(-1); return; }
      if (e.key === 'Enter') {
        if (target.id !== 'palette-input') return;
        e.preventDefault();
        this.pickPaletteIndex(this.overlayIndex);
        return;
      }
      if (e.key === 'Tab') { e.preventDefault(); return; }
      return;
    }

    if (this.gotoState) {
      if (e.key === 'Enter' && !composing && target.id === 'goto-input') {
        e.preventDefault();
        this.confirmGotoLine();
      }
      return;
    }

    if (this.modal) {
      if (composing) return;
      if (this.modal.type === 'confirm' && e.key === 'Enter') {
        const tag = target.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'BUTTON') {
          const idx = this.defaultConfirmIndex();
          if (idx >= 0) {
            e.preventDefault();
            this.chooseConfirm(idx);
          }
        }
        return;
      }
      if (e.key === 'Tab') this.trapModalFocus(e);
      return;
    }

    if (!composing && target && (target.id === 'find-input' || target.id === 'replace-input')) {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.findEnter(e.shiftKey);
        return;
      }
    }

    handleGlobalKeydown(e, this);
  }

  private trapModalFocus(e: KeyboardEvent): void {
    const modal = document.querySelector('.modal') as HTMLElement | null;
    if (!modal) return;
    const focusables = Array.from(modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')) as HTMLElement[];
    const vis = focusables.filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!vis.length) {
      e.preventDefault();
      return;
    }
    const first = vis[0];
    const last = vis[vis.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey) {
      if (active === first || !active || !modal.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  private handleEscape(): boolean {
    if (this.popover) {
      this.closePopover();
      return true;
    }
    if (this.overlay) {
      this.closeOverlay(true);
      return true;
    }
    if (this.modal) {
      if (this.modal.type === 'confirm') this.cancelConfirm();
      else this.closeModal();
      return true;
    }
    if (this.gotoState) {
      this.closeGoto();
      this.focusEditor();
      return true;
    }
    if (this.find.open) {
      this.closeFind(true);
      return true;
    }
    if (this.focusMode) {
      this.toggleFocusMode();
      return true;
    }
    return false;
  }
}