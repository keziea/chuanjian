export type EncodingId =
  | 'utf8' | 'utf8-bom' | 'utf16le' | 'utf16be'
  | 'gb18030' | 'big5' | 'shift_jis' | 'windows-1252';

export type Eol = 'LF' | 'CRLF';
export type ThemeId = 'warm' | 'xuan' | 'mist' | 'sakura' | 'pine' | 'night';
export type FontFamilyId = 'serif' | 'sans' | 'mono';
export type PaperWidth = 'wide' | 'medium' | 'narrow';

export interface Pos { line: number; col: number; }
export interface SelRange { start: Pos; end: Pos; }

export interface SearchMatch {
  startLine: number; startCol: number;
  endLine: number; endCol: number;
  preview: string;
  start?: number; end?: number;
}

export interface SearchOptions {
  regex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface SearchResult {
  ok: boolean;
  error?: string;
  matches: SearchMatch[];
  totalFound: number;
  truncated: boolean;
  scannedBytes?: number;
  elapsedMs: number;
}

export interface Settings {
  theme: ThemeId;
  fontFamily: FontFamilyId;
  fontSize: number;
  lineHeight: number;
  paperWidth: PaperWidth;
  showLineNumbers: boolean;
  letterSpacing: number;
  tabSize: number;
  wrapByDefault: boolean;
  typewriter: boolean;
  autoSaveDraft: boolean;
  dailyGoal: number;
}

export interface EditorSettings {
  fontSize: number;
  fontFamily: FontFamilyId;
  lineHeight: number;
  paperWidth: PaperWidth;
  showLineNumbers: boolean;
  letterSpacing: number;
  tabSize: number;
  typewriter: boolean;
  focusDim: boolean;
}

export interface RecentItem {
  path: string; name: string; dir: string; size: number; mtimeMs: number; openedAt: number;
}

export interface WritingStats { date: string; words: number; goal: number; }

export interface OpenedDoc {
  docId: string; path: string; name: string; size: number;
  mode: 'full' | 'huge'; encoding: EncodingId; eol: Eol; language: string; mtimeMs: number;
}

export interface HugeInfo {
  docId: string;
  firstLines: string[];
  lineCount: number | null;
  charCount: number;
  longestLineBytes: number;
  progress: number;
  editableLimit: number;
  canLoadAll: boolean;
  totalLines?: number;
  elapsedMs?: number;
}

export interface FindState {
  open: boolean;
  replaceOpen: boolean;
  query: string;
  replacement: string;
  options: SearchOptions;
  matches: SearchMatch[];
  current: number;
  totalFound: number;
  truncated: boolean;
  error: string;
  searching: boolean;
  progressText: string;
  lastScanned?: number;
}

export interface SessionTab {
  id: string; path: string | null; name: string;
  dirty: boolean; encoding: EncodingId; eol: Eol; language: string;
  wrap: boolean; previewOpen: boolean;
  cursor: Pos; scrollTopRow: number;
  draft?: boolean; savedAt?: number | null;
}

export interface Session {
  version: 1;
  activeTabId: string | null;
  sidebarTab: 'files' | 'outline';
  sidebarCollapsed: boolean;
  tabs: SessionTab[];
}

export interface Bootstrap {
  settings: Settings;
  session: Session | null;
  recents: RecentItem[];
  stats: WritingStats;
  drafts: Record<string, string>;
  window: { maximized: boolean };
}