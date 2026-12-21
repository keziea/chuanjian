import type { EncodingId, Eol, Settings, ThemeId, RecentItem, WritingStats, Session, FindState } from './core/types';

export {};

declare global {
  interface Window {
    cj: {
      platform: string;
      isE2E: boolean;
      win: {
        minimize(): Promise<void>;
        toggleMaximize(): Promise<boolean | void>;
        close(): Promise<void>;
        forceClose(): Promise<void>;
        isMaximized(): Promise<boolean>;
        setFullscreen(flag: boolean): Promise<void>;
        onMaximizeChange(cb: (max: boolean) => void): () => void;
        onBeforeClose(cb: () => void): () => void;
      };
      dialog: {
        openFiles(): Promise<string[]>;
        saveAs(payload: { defaultPath?: string; filters?: any[]; title?: string }): Promise<string | null>;
      };
      doc: {
        open(payload: { path: string; encoding?: EncodingId | string; forceNew?: boolean }): Promise<any>;
        close(docId: string): Promise<any>;
        save(payload: { path: string; text: string; encoding: string; eol: Eol; docId?: string }): Promise<{ path: string; size: number; mtimeMs: number }>;
        readEncoding(payload: { path: string; encoding: string }): Promise<{ text: string; encoding: EncodingId; eol: Eol; size: number }>;
        reveal(path: string): Promise<any>;
        onExternalChange(cb: (payload: { path: string; mtimeMs: number; size: number; deleted?: boolean }) => void): () => void;
        onIndexProgress(cb: (payload: { docId: string; progress: number; lines: number; scannedBytes: number }) => void): () => void;
        onIndexDone(cb: (payload: { docId: string; totalLines?: number; charCount?: number; elapsedMs?: number; checkpointsCount?: number; error?: string }) => void): () => void;
        onSearchProgress(cb: (payload: { docId: string; jobId: string | number; scanned: number; size: number; found: number }) => void): () => void;
        readViewport(docId: string, startLine: number, count: number): Promise<{ lines: string[]; startLine: number; truncated: boolean }>;
        readFraction(docId: string, fraction: number, count: number): Promise<{ lines: string[]; fraction: number; truncated: boolean; atStart: boolean; atEnd: boolean }>;
        loadAll(docId: string): Promise<{ text: string; size: number; mtimeMs: number }>;
        search(payload: { docId: string; jobId: string; query: string; options: { regex: boolean; caseSensitive: boolean; wholeWord: boolean } }): Promise<any>;
        cancelSearch(payload: { docId: string }): Promise<any>;
      };
      store: {
        bootstrap(): Promise<{ settings: Settings; session: Session | null; recents: RecentItem[]; stats: WritingStats; drafts: Record<string, string>; window: { maximized: boolean } }>;
        saveSettings(settings: Settings): Promise<any>;
        resetSettings(): Promise<Settings>;
        saveSession(session: Session): Promise<any>;
        saveDraft(tabId: string, text: string): Promise<any>;
        clearDraft(tabId: string): Promise<any>;
        saveStats(stats: WritingStats): Promise<any>;
      };
      recents: {
        add(path: string): Promise<RecentItem[]>;
        remove(path: string): Promise<RecentItem[]>;
        clear(): Promise<RecentItem[]>;
      };
      clip: {
        readText(): Promise<string>;
        writeText(text: string): Promise<any>;
      };
      getLaunchPaths(): Promise<string[]>;
      onOpenPaths(cb: (paths: string[]) => void): () => void;
      getPathForFile(file: File): string;
    };
    __CJ_APP__?: any;
    __CJ_DEBUG__?: any;
  }
}