export interface ToolResult { text: string; message: string; }

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false });

export const TITLE_CASE_WORDS = false;

export function upperCase(text: string): ToolResult {
  return { text: text.toUpperCase(), message: '已转为大写' };
}

export function lowerCase(text: string): ToolResult {
  return { text: text.toLowerCase(), message: '已转为小写' };
}

export function titleCase(text: string): ToolResult {
  const out = text.replace(/[A-Za-z][A-Za-z'’-]*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  return { text: out, message: '已转为标题式' };
}

const lineCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'variant' });

export function sortLinesAsc(text: string): ToolResult {
  const lines = text.split('\n').sort((a, b) => lineCollator.compare(a, b));
  return { text: lines.join('\n'), message: '已按行升序排序' };
}

export function sortLinesDesc(text: string): ToolResult {
  const lines = text.split('\n').sort((a, b) => lineCollator.compare(b, a));
  return { text: lines.join('\n'), message: '已按行降序排序' };
}

export function dedupeLines(text: string): ToolResult {
  const seen = new Set<string>();
  const out: string[] = [];
  const lines = text.split('\n');
  let removed = 0;
  for (const line of lines) {
    if (seen.has(line)) { removed++; continue; }
    seen.add(line);
    out.push(line);
  }
  return { text: out.join('\n'), message: `已行去重（删除 ${removed} 行）` };
}

export function removeEmptyLines(text: string): ToolResult {
  const lines = text.split('\n');
  const kept = lines.filter((l) => l.trim().length > 0);
  return { text: kept.join('\n'), message: `已去掉空行（删除 ${lines.length - kept.length} 行）` };
}

export function trimTrailingSpaces(text: string): ToolResult {
  const lines = text.split('\n');
  const out = lines.map((l) => l.replace(/[ \t]+$/, ''));
  return { text: out.join('\n'), message: '已修剪行尾空白' };
}

export function formatJson(text: string): ToolResult {
  try {
    const value = JSON.parse(text);
    return { text: JSON.stringify(value, null, 2), message: 'JSON 已格式化（2 空格缩进）' };
  } catch (err: any) {
    throw new Error('JSON 解析失败：' + (err && err.message ? err.message : String(err)));
  }
}

export function minifyJson(text: string): ToolResult {
  try {
    const value = JSON.parse(text);
    return { text: JSON.stringify(value), message: 'JSON 已压缩' };
  } catch (err: any) {
    throw new Error('JSON 解析失败：' + (err && err.message ? err.message : String(err)));
  }
}

export function base64Encode(text: string): ToolResult {
  const bytes = encoder.encode(text);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step) as unknown as number[]);
  }
  return { text: btoa(binary), message: '已进行 Base64 编码' };
}

export function base64Decode(text: string): ToolResult {
  const cleaned = text.replace(/\s+/g, '');
  if (!cleaned) throw new Error('不是有效的 Base64 文本');
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(cleaned) || cleaned.length % 4 === 1) {
    throw new Error('不是有效的 Base64 文本');
  }
  try {
    let norm = cleaned.replace(/-/g, '+').replace(/_/g, '/');
    while (norm.length % 4 !== 0) norm += '=';
    const bin = atob(norm);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const out = decoder.decode(bytes);
    return { text: out, message: '已进行 Base64 解码' };
  } catch {
    throw new Error('不是有效的 Base64 文本');
  }
}

export function insertDateTime(_text: string, now = new Date()): ToolResult {
  const p = (n: number) => String(n).padStart(2, '0');
  const s = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}`;
  return { text: s, message: '已插入日期时间 ' + s };
}

export const TOOL_FUNCTIONS: Record<string, (text: string) => ToolResult> = {
  upper: upperCase,
  lower: lowerCase,
  title: titleCase,
  sortAsc: sortLinesAsc,
  sortDesc: sortLinesDesc,
  dedupe: dedupeLines,
  removeEmpty: removeEmptyLines,
  trimTrailing: trimTrailingSpaces,
  formatJson,
  minifyJson,
  base64Encode,
  base64Decode,
  insertDateTime: (t) => insertDateTime(t),
};