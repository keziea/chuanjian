export interface TextStats {
  words: number;
  chars: number;
  charsNoSpace: number;
  lines: number;
  paragraphs: number;
  cjk: number;
  latinWords: number;
}

const CJK_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/;
const WORD_RE = /[A-Za-z0-9_\u00C0-\u024F]/;

/** 字数：CJK 每字 1；连续拉丁字母/数字串算 1 个词；标点空白不计。 */
export function countWords(text: string): number {
  if (!text) return 0;
  let count = 0;
  let inWord = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (CJK_RE.test(ch)) {
      count++;
      inWord = false;
    } else if (WORD_RE.test(ch)) {
      if (!inWord) {
        count++;
        inWord = true;
      }
    } else if ((ch === "'" || ch === '-' || ch === '’') && inWord) {
      // 词内连接符不打断
    } else {
      inWord = false;
    }
  }
  return count;
}

export function analyzeText(text: string): TextStats {
  let cjk = 0;
  let latinWords = 0;
  let charsNoSpace = 0;
  let inWord = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') charsNoSpace++;
    if (CJK_RE.test(ch)) {
      cjk++;
      inWord = false;
    } else if (WORD_RE.test(ch)) {
      if (!inWord) {
        latinWords++;
        inWord = true;
      }
    } else if ((ch === "'" || ch === '-' || ch === '’') && inWord) {
      // 词内连接符
    } else {
      inWord = false;
    }
  }
  let lines = 1;
  let paragraphs = 0;
  let inBlank = true;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 10) {
      lines++;
      inBlank = true;
    } else if (c !== 13) {
      const isWs = c === 32 || c === 9;
      if (inBlank && !isWs) {
        paragraphs++;
        inBlank = false;
      }
    }
  }
  return {
    words: cjk + latinWords,
    chars: text.length,
    charsNoSpace,
    lines,
    paragraphs,
    cjk,
    latinWords,
  };
}

export function fmtCount(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  return String(Math.round(n));
}

export function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

export function fmtDuration(ms: number): string {
  if (ms < 1000) return Math.round(ms) + ' ms';
  if (ms < 60000) return (ms / 1000).toFixed(ms < 10000 ? 2 : 1) + ' s';
  const m = Math.floor(ms / 60000);
  const s = Math.round((ms % 60000) / 1000);
  return `${m} 分 ${s} 秒`;
}