export interface OutlineItem {
  line: number;
  level: number;
  text: string;
}

const MD_HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const TXT_CHAPTER = /^(?:第[0-9零一二三四五六七八九十百千万两〇]+[章节回卷篇部].*|卷[0-9零一二三四五六七八九十百千万两〇]+.*|序章(?:\s.*)?|楔子(?:\s.*)?|尾声(?:\s.*)?|后记(?:\s.*)?|Chapter\s+\d+.*)$/i;

export function isTxtChapterLine(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 60) return false;
  return TXT_CHAPTER.test(t);
}

function cleanMdInline(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .trim();
}

export function extractOutline(lines: string[], lang: string, limit = 400): OutlineItem[] {
  const out: OutlineItem[] = [];
  if (lang !== 'markdown' && lang !== 'plaintext') return out;
  for (let i = 0; i < lines.length && out.length < limit; i++) {
    const line = lines[i];
    if (!line) continue;
    if (lang === 'markdown') {
      const m = MD_HEADING.exec(line);
      if (m) {
        const text = cleanMdInline(m[2]).slice(0, 80);
        if (text) out.push({ line: i, level: m[1].length, text });
      }
    } else {
      const t = line.trim();
      if (t.length <= 60 && TXT_CHAPTER.test(t)) {
        out.push({ line: i, level: 1, text: t });
      }
    }
  }
  return out;
}