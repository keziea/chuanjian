import type { SearchOptions, SearchResult } from '../core/types';

interface SearchRequest {
  type: 'search';
  id: number;
  version: number;
  text?: string;
  query: string;
  options: SearchOptions;
  limit: number;
}

let currentVersion = -1;
let currentText = '';
let lineStarts: number[] = [];

function buildLineStarts(text: string): number[] {
  const starts: number[] = [0];
  let idx = -1;
  while ((idx = text.indexOf('\n', idx + 1)) !== -1) starts.push(idx + 1);
  return starts;
}

function findLine(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(0, hi);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countNewlines(s: string, start: number, end: number): { count: number; last: number } {
  let count = 0;
  let last = -1;
  for (let i = start; i < end; i++) {
    if (s.charCodeAt(i) === 10) { count++; last = i; }
  }
  return { count, last };
}

function runSearch(req: SearchRequest): SearchResult {
  const started = performance.now();
  const q = String(req.query || '');
  if (!q) return { ok: true, matches: [], totalFound: 0, truncated: false, elapsedMs: 0 };
  const text = req.text != null ? req.text : currentText;
  if (req.text != null && req.version !== currentVersion) {
    currentText = req.text;
    currentVersion = req.version;
    lineStarts = buildLineStarts(currentText);
  }
  if (text !== currentText) {
    currentText = text;
    currentVersion = req.version;
    lineStarts = buildLineStarts(currentText);
  }

  const opts = req.options;
  let source: string;
  if (opts.regex) source = q;
  else source = escapeRegExp(q);
  if (opts.wholeWord) source = '(?<![A-Za-z0-9_\\u4e00-\\u9fff])(?:' + source + ')(?![A-Za-z0-9_\\u4e00-\\u9fff])';
  const flags = 'g' + (opts.caseSensitive ? '' : 'i');
  let re: RegExp;
  try {
    re = new RegExp(source, flags);
  } catch (err: any) {
    return { ok: false, error: '正则表达式无效：' + (err && err.message ? err.message : String(err)), matches: [], totalFound: 0, truncated: false, elapsedMs: performance.now() - started };
  }

  const matches: any[] = [];
  let totalFound = 0;
  let truncated = false;
  let m: RegExpExecArray | null;
  let guard = 0;
  const maxGuard = text.length * 2 + 100000;
  while ((m = re.exec(text)) !== null && guard++ < maxGuard) {
    const start = m.index;
    const matchText = m[0];
    const end = start + matchText.length;
    totalFound++;
    if (matches.length < req.limit) {
      const sl = findLine(lineStarts, start);
      const sc = start - lineStarts[sl];
      const el = findLine(lineStarts, Math.max(start, end - (matchText.length > 0 ? 1 : 0)));
      const ec = end - lineStarts[el];
      const lineEndRaw = text.indexOf('\n', lineStarts[sl]);
      const lineEnd = lineEndRaw === -1 ? text.length : lineEndRaw;
      const pStart = Math.max(lineStarts[sl], start - 48);
      const pEnd = Math.min(lineEnd, start + Math.max(matchText.length, 1) + 72);
      const preview = (pStart > lineStarts[sl] ? '…' : '') + text.slice(pStart, pEnd).replace(/\r/g, '').replace(/\n/g, ' ⏎ ') + (pEnd < lineEnd ? '…' : '');
      matches.push({ startLine: sl, startCol: sc, endLine: el, endCol: ec, preview, start, end });
    } else {
      truncated = true;
    }
    if (matchText.length === 0) {
      // 零长度匹配：推进一位防止死循环
      if (re.lastIndex <= start) re.lastIndex = start + 1;
      if (re.lastIndex > text.length) break;
    }
  }
  return {
    ok: true,
    matches,
    totalFound,
    truncated: truncated || matches.length < totalFound,
    elapsedMs: performance.now() - started,
  };
}

self.onmessage = (ev: MessageEvent) => {
  const req = ev.data as SearchRequest;
  if (!req || req.type !== 'search') return;
  try {
    const result = runSearch(req);
    (self as any).postMessage({ type: 'result', id: req.id, result });
  } catch (err: any) {
    (self as any).postMessage({
      type: 'result', id: req.id,
      result: { ok: false, error: '查找失败：' + (err && err.message ? err.message : String(err)), matches: [], totalFound: 0, truncated: false, elapsedMs: 0 },
    });
  }
};