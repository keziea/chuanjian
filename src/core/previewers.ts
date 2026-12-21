import MarkdownIt from 'markdown-it';
import type { Token } from './highlighter';
import { highlightSegment } from './highlighter';
import { MAX_PREVIEW_TXT_CHARS } from './constants';
import { isTxtChapterLine } from './outline';

export type PreviewResult =
  | { kind: 'html'; html: string; note?: string }
  | { kind: 'iframe'; html: string; note?: string }
  | { kind: 'json'; html: string; note: string }
  | { kind: 'table'; headers: string[]; rows: string[][]; note: string }
  | { kind: 'message'; message: string }
  | { kind: 'error'; message: string };

export function escapeHtml(s: string): string {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let mdInstance: MarkdownIt | null = null;

function getMd(): MarkdownIt {
  if (mdInstance) return mdInstance;
  const md = new MarkdownIt({ html: false, linkify: true, breaks: false, typographer: false });
  // 图片不加载任何资源：占位展示 alt 与 URL
  md.renderer.rules.image = (tokens, idx) => {
    const alt = md.utils.escapeHtml(tokens[idx].content || '');
    const src = md.utils.escapeHtml(tokens[idx].attrGet('src') || '');
    return `<span class="md-img-ph"><span class="md-img-ico">▧</span><span class="md-img-alt">${alt || '图片'}</span><span class="md-img-url">${src}</span></span>`;
  };
  const defaultLinkOpen = md.renderer.rules.link_open || ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    tokens[idx].attrSet('target', '_blank');
    tokens[idx].attrSet('rel', 'noopener noreferrer');
    return defaultLinkOpen(tokens, idx, options, env, self);
  };
  mdInstance = md;
  return md;
}

export function renderMarkdown(text: string): PreviewResult {
  let src = String(text || '');
  // 任务列表转为安全字符（不启用原始 HTML）
  src = src.replace(/^(\s*[-*+]\s+)\[([ xX])\]\s+/gm, (_m, prefix: string, mark: string) => prefix + (mark.toLowerCase() === 'x' ? '☑ ' : '☐ '));
  const html = getMd().render(src);
  return { kind: 'html', html };
}

export function renderTxtPreview(text: string): PreviewResult {
  const src = String(text || '');
  const limited = src.length > MAX_PREVIEW_TXT_CHARS;
  const chunk = limited ? src.slice(0, MAX_PREVIEW_TXT_CHARS) : src;
  const rawLines = chunk.split('\n');
  if (limited) rawLines.pop(); // 去掉被截断的半行
  const blocks: string[][] = [];
  let cur: string[] = [];
  for (const line of rawLines) {
    if (line.trim() === '') {
      if (cur.length) { blocks.push(cur); cur = []; }
    } else {
      cur.push(line);
    }
  }
  if (cur.length) blocks.push(cur);

  const parts: string[] = [];
  parts.push('<article class="txt-preview">');
  for (const block of blocks) {
    const first = block[0].trim();
    if (isTxtChapterLine(first)) {
      parts.push(`<h2 class="txt-chapter">${escapeHtml(first)}</h2>`);
      if (block.length > 1) {
        parts.push('<p>' + block.slice(1).map((l) => escapeHtml(l.trim())).join('<br>') + '</p>');
      }
      continue;
    }
    if (/^[-*_]{3,}$/.test(first) && block.length === 1) {
      parts.push('<hr>');
      continue;
    }
    if (/^#{1,6}\s+/.test(first) && block.length === 1) {
      parts.push(`<h3>${escapeHtml(first.replace(/^#{1,6}\s+/, ''))}</h3>`);
      continue;
    }
    parts.push('<p>' + block.map((l) => escapeHtml(l.trim())).join('<br>') + '</p>');
  }
  parts.push('</article>');
  if (limited) {
    parts.push(`<div class="preview-note">预览仅展示前 ${MAX_PREVIEW_TXT_CHARS.toLocaleString()} 字符，完整内容请在编辑区查看。</div>`);
  }
  return { kind: 'html', html: parts.join('') };
}

export interface HtmlPreviewTheme { bg: string; ink: string; accent: string; line: string; codeBg: string; }

export function renderHtmlPreview(text: string, theme?: HtmlPreviewTheme): PreviewResult {
  const src = String(text || '');
  if (src.length > 1500000) return { kind: 'message', message: 'HTML 文档超过 150 万字符，已暂停实时预览。' };
  const t = theme || { bg: '#faf3e6', ink: '#3b2f26', accent: '#b4552f', line: '#e4d8c4', codeBg: '#f1e8d8' };
  const style = `
    :root{color-scheme:light dark}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;background:${t.bg};color:${t.ink};}
    body{padding:28px 32px 48px;font-family:"Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;font-size:15px;line-height:1.75;max-width:860px;margin:0 auto;word-break:break-word;}
    h1,h2,h3,h4{font-family:"SimSun","STSong",serif;line-height:1.35;color:${t.ink};margin:1.4em 0 .6em}
    h1{font-size:2em;border-bottom:1px solid ${t.line};padding-bottom:.3em}
    a{color:${t.accent}}
    img{max-width:100%;height:auto;border-radius:8px}
    pre,code{font-family:"Cascadia Mono",Consolas,monospace;background:${t.codeBg};border-radius:6px}
    code{padding:2px 6px;font-size:.9em}pre{padding:14px 16px;overflow:auto}pre code{padding:0;background:transparent}
    blockquote{margin:1em 0;padding:.4em 1em;border-left:3px solid ${t.accent};background:${t.codeBg};border-radius:0 8px 8px 0}
    table{border-collapse:collapse;width:100%;margin:1em 0}th,td{border:1px solid ${t.line};padding:8px 10px;text-align:left}
    th{background:${t.codeBg}}
    hr{border:none;border-top:1px solid ${t.line};margin:2em 0}
    input,button,select,textarea{font:inherit}
  `;
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:;"><style>${style}</style></head><body>${src}</body></html>`;
  return { kind: 'iframe', html: doc, note: '脚本已禁用 · 安全预览' };
}

/** 剥离 JSONC 注释（尊重字符串），供预览使用。 */
export function stripJsonComments(src: string): string {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '"') {
      out += c;
      i++;
      while (i < n) {
        const ch = src[i];
        out += ch;
        i++;
        if (ch === '\\' && i < n) { out += src[i]; i++; continue; }
        if (ch === '"') break;
      }
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i = Math.min(n, i + 2);
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

export function tokensToHtml(tokens: Token[]): string {
  return tokens.map((t) => (t.cls ? `<span class="tk-${t.cls}">${escapeHtml(t.text)}</span>` : escapeHtml(t.text))).join('');
}

function jsonErrorInfo(err: any): string {
  const msg = String(err && err.message ? err.message : err);
  const m = /line\s+(\d+)\s+column\s+(\d+)/i.exec(msg);
  if (m) return `第 ${m[1]} 行，第 ${m[2]} 列：${msg.replace(/\s*\(line.*$/, '')}`;
  const p = /position\s+(\d+)/i.exec(msg);
  if (p) return `位置 ${p[1]}：${msg}`;
  return msg;
}

export function renderJsonPreview(text: string, lang: 'json' | 'jsonc'): PreviewResult {
  const src = String(text || '').trim();
  if (!src) return { kind: 'message', message: '空文档，没有可预览的 JSON 内容。' };
  try {
    const value = JSON.parse(lang === 'jsonc' ? stripJsonComments(src) : src);
    const formatted = JSON.stringify(value, null, 2);
    const lines = formatted.split('\n');
    let html = '';
    // 逐行高亮，控制预览 DOM 体量
    const limit = Math.min(lines.length, 4000);
    for (let i = 0; i < limit; i++) html += tokensToHtml(highlightSegment(lines[i], 'json')) + '\n';
    if (lines.length > limit) html += `… 其余 ${lines.length - limit} 行未展示\n`;
    let note = '已通过 JSON 校验';
    if (Array.isArray(value)) note = `顶层：数组 · ${value.length} 项`;
    else if (value && typeof value === 'object') note = `顶层：对象 · ${Object.keys(value).length} 个键`;
    else note = `顶层：${value === null ? 'null' : typeof value}`;
    if (lines.length > limit) note += ` · 预览仅展示前 ${limit} 行`;
    return { kind: 'json', html, note };
  } catch (err: any) {
    return { kind: 'error', message: 'JSON 解析失败：' + jsonErrorInfo(err) };
  }
}

export interface ParsedTable {
  headers: string[];
  rows: string[][];
  totalRows: number;
  truncated: boolean;
  columnLimit: boolean;
  unclosed: boolean;
}

export function parseDelimited(src: string, delimiter: string, maxRows = 300, maxCols = 60): ParsedTable {
  const text = String(src || '');
  const all: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;
  let i = 0;
  const n = text.length;
  const MAX_STORED = maxRows + 2;
  const pushField = () => {
    if (row.length < maxCols + 1) row.push(field);
    field = '';
    fieldStarted = false;
  };
  const pushRow = () => {
    // 忽略文件末尾由换行产生的纯空行
    if (!(row.length === 0 && field === '' && !fieldStarted)) {
      pushField();
      if (!(row.length === 1 && row[0] === '')) all.push(row);
    }
    row = [];
  };
  while (i < n) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; }
        else { inQuotes = false; i++; }
      } else { field += c; i++; }
    } else if (c === '"' && field === '' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
      i++;
    } else if (c === delimiter) {
      pushField();
      i++;
    } else if (c === '\n' || c === '\r') {
      pushField();
      if (!(row.length === 1 && row[0] === '')) all.push(row);
      row = [];
      if (c === '\r' && text[i + 1] === '\n') i += 2; else i++;
    } else {
      field += c;
      fieldStarted = true;
      i++;
    }
    // 防止极端超长无换行 CSV 占用过多内存：仍然保留解析，但 all 只存前 MAX_STORED 行
    if (all.length > MAX_STORED) {
      // 丢弃多余存储，仅计数
      all.length = MAX_STORED;
      // 继续解析计数：用一个哨兵计数
      break;
    }
  }
  // 上面 break 时需继续统计余下行数（简化：完整扫描但只存前 MAX_STORED 行）
  if (i < n) {
    let extraRows = 0;
    let inQ = inQuotes;
    while (i < n) {
      const c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') i += 2;
          else { inQ = false; i++; }
        } else i++;
      } else if (c === '"') { inQ = true; i++; }
      else if (c === '\n' || c === '\r') {
        extraRows++;
        if (c === '\r' && text[i + 1] === '\n') i += 2; else i++;
      } else i++;
    }
    const dataRowsCount = Math.max(0, all.length - 1) + extraRows;
    const headers = (all[0] || []).slice(0, maxCols);
    const rows = all.slice(1, 1 + maxRows).map((r) => {
      const out = r.slice(0, maxCols);
      while (out.length < headers.length) out.push('');
      return out;
    });
    return {
      headers,
      rows,
      totalRows: dataRowsCount,
      truncated: dataRowsCount > maxRows,
      columnLimit: all.some((r) => r.length > maxCols),
      unclosed: inQ,
    };
  }
  if (field !== '' || row.length > 0) {
    pushField();
    if (!(row.length === 1 && row[0] === '')) all.push(row);
    row = [];
  }
  const headers = (all[0] || []).slice(0, maxCols);
  const dataRows = all.slice(1);
  const rows = dataRows.slice(0, maxRows).map((r) => {
    const out = r.slice(0, maxCols);
    while (out.length < headers.length) out.push('');
    return out;
  });
  return {
    headers,
    rows,
    totalRows: dataRows.length,
    truncated: dataRows.length > maxRows,
    columnLimit: all.some((r) => r.length > maxCols),
    unclosed: inQuotes,
  };
}

export function renderTablePreview(text: string, delimiter: string, label: string): PreviewResult {
  if (!String(text || '').trim()) return { kind: 'message', message: '没有可预览的表格数据。' };
  const t = parseDelimited(text, delimiter, 300, 60);
  if (!t.headers.length) return { kind: 'message', message: '没有可预览的表格数据。' };
  let note = `${t.totalRows} 行 × ${t.headers.length} 列`;
  if (t.truncated) note += ' · 仅展示前 300 行';
  if (t.columnLimit) note += ' · 列数超过 60，仅展示前 60 列';
  if (t.unclosed) note += ' · 存在未闭合的引号';
  return { kind: 'table', headers: t.headers, rows: t.rows, note: `${label} · ${note}` };
}

export function renderPreview(kind: string, text: string, opts?: { htmlTheme?: HtmlPreviewTheme }): PreviewResult {
  try {
    switch (kind) {
      case 'markdown': return renderMarkdown(text);
      case 'plaintext': return renderTxtPreview(text);
      case 'html': return renderHtmlPreview(text, opts && opts.htmlTheme);
      case 'json': return renderJsonPreview(text, 'json');
      case 'jsonc': return renderJsonPreview(text, 'jsonc');
      case 'csv': return renderTablePreview(text, ',', 'CSV');
      case 'tsv': return renderTablePreview(text, '\t', 'TSV');
      default: return { kind: 'message', message: '当前格式暂无预览。' };
    }
  } catch (err: any) {
    return { kind: 'error', message: '预览失败：' + (err && err.message ? err.message : String(err)) };
  }
}