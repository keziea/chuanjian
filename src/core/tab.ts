import type { EncodingId, Eol, Pos } from './types';
import type { TextModel } from './textModel';

/**
 * 一个打开的文档标签（界面层状态）。
 * - mode==='full'：model 为全文唯一事实来源，可编辑；
 * - mode==='huge'：全文只在磁盘与主进程引擎中，渲染端仅存首屏与索引元数据。
 */
export interface DocTab {
  id: string;
  path: string | null;
  name: string;
  encoding: EncodingId;
  eol: Eol;
  language: string;
  size: number;
  mtimeMs: number;
  mode: 'full' | 'huge';
  docId: string;

  /* 完整编辑通道 */
  model: TextModel | null;
  savedVersion: number;
  dirty: boolean;
  draft: boolean;
  savedAt?: number | null;

  /* 视图与会话 */
  wrap: boolean;
  previewOpen: boolean;
  cursor: Pos;
  anchor: Pos | null;
  scrollTopRow: number;

  /* 极速只读通道 */
  hugeFirstLines: string[];
  canLoadAll: boolean;
  hugeProgress: number;
  hugeScannedBytes: number;
  hugeEstLines: number;
  hugeIndexed: boolean;
  hugeError: string;
  hugeTotalLines: number;
  hugeCharCount: number;
  hugeElapsedMs: number;
  hugeCheckpoints: number;

  /* 运行时附加标记 */
  hugeSearching?: boolean;
}

export function newTabId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `tab-${Date.now()}-${rand}`;
}

export function formatSize(bytes: number): string {
  if (!(bytes > 0)) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(bytes >= 100 * 1024 ? 0 : 1)} KB`;
  return `${bytes} B`;
}