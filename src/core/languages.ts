export interface LangInfo {
  id: string;
  name: string;
  short: string;
  color: string;
  exts: string[];
  wrapByDefault: boolean;
  preview: boolean;
  autoIndent: boolean;
  codeLike: boolean;
}

export const LANGS: LangInfo[] = [
  { id: 'plaintext', name: '纯文本', short: 'TXT', color: '#b7803e', exts: ['txt', 'text', 'nfo', 'me'], wrapByDefault: true, preview: true, autoIndent: false, codeLike: false },
  { id: 'markdown', name: 'Markdown', short: 'MD', color: '#3e7f8f', exts: ['md', 'markdown', 'mdown', 'mkd'], wrapByDefault: true, preview: true, autoIndent: false, codeLike: false },
  { id: 'json', name: 'JSON', short: 'JSON', color: '#b4552f', exts: ['json', 'jsonl', 'geojson'], wrapByDefault: false, preview: true, autoIndent: true, codeLike: true },
  { id: 'jsonc', name: 'JSON with Comments', short: 'JSONC', color: '#b4552f', exts: ['jsonc', 'json5'], wrapByDefault: false, preview: true, autoIndent: true, codeLike: true },
  { id: 'xml', name: 'XML', short: 'XML', color: '#8a5aa8', exts: ['xml', 'xsd', 'xsl', 'svg', 'plist'], wrapByDefault: false, preview: false, autoIndent: true, codeLike: true },
  { id: 'html', name: 'HTML', short: 'HTML', color: '#c0562f', exts: ['html', 'htm'], wrapByDefault: false, preview: true, autoIndent: true, codeLike: true },
  { id: 'css', name: 'CSS', short: 'CSS', color: '#3a72b8', exts: ['css', 'scss', 'less'], wrapByDefault: false, preview: false, autoIndent: true, codeLike: true },
  { id: 'javascript', name: 'JavaScript / TypeScript', short: 'JS', color: '#b58b1e', exts: ['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx'], wrapByDefault: false, preview: false, autoIndent: true, codeLike: true },
  { id: 'yaml', name: 'YAML', short: 'YAML', color: '#8a5aa8', exts: ['yaml', 'yml'], wrapByDefault: false, preview: false, autoIndent: true, codeLike: true },
  { id: 'csv', name: 'CSV', short: 'CSV', color: '#3b8a64', exts: ['csv'], wrapByDefault: true, preview: true, autoIndent: false, codeLike: false },
  { id: 'tsv', name: 'TSV', short: 'TSV', color: '#3b8a64', exts: ['tsv'], wrapByDefault: true, preview: true, autoIndent: false, codeLike: false },
  { id: 'ini', name: 'INI / TOML / ENV', short: 'INI', color: '#7a6a54', exts: ['ini', 'cfg', 'conf', 'toml', 'env', 'properties'], wrapByDefault: false, preview: false, autoIndent: true, codeLike: true },
  { id: 'sql', name: 'SQL', short: 'SQL', color: '#4c6fa8', exts: ['sql'], wrapByDefault: false, preview: false, autoIndent: true, codeLike: true },
  { id: 'python', name: 'Python', short: 'PY', color: '#3f7e6b', exts: ['py', 'pyw'], wrapByDefault: false, preview: false, autoIndent: true, codeLike: true },
  { id: 'log', name: '日志', short: 'LOG', color: '#9b6a3c', exts: ['log', 'out', 'trace'], wrapByDefault: true, preview: false, autoIndent: false, codeLike: false },
  { id: 'shell', name: 'Shell / PowerShell / Batch', short: 'SH', color: '#5f7f5a', exts: ['sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd'], wrapByDefault: false, preview: false, autoIndent: true, codeLike: true },
];

const LANG_MAP = new Map<string, LangInfo>(LANGS.map((l) => [l.id, l]));
const EXT_MAP = new Map<string, string>();
for (const l of LANGS) for (const e of l.exts) EXT_MAP.set(e, l.id);

export const ENCODING_NAMES: Record<string, string> = {
  utf8: 'UTF-8',
  'utf8-bom': 'UTF-8 BOM',
  utf16le: 'UTF-16 LE',
  utf16be: 'UTF-16 BE',
  gb18030: 'GB18030',
  big5: 'Big5',
  shift_jis: 'Shift_JIS',
  windows_1252: 'Windows-1252',
  'windows-1252': 'Windows-1252',
};

export const ENCODING_LIST = ['utf8', 'utf8-bom', 'utf16le', 'utf16be', 'gb18030', 'big5', 'shift_jis', 'windows-1252'];

export function getLang(id: string): LangInfo {
  return LANG_MAP.get(id) || LANG_MAP.get('plaintext')!;
}

export function languageName(id: string): string {
  return getLang(id).name;
}

export function detectLanguage(fileName: string, firstLine = ''): string {
  const lower = String(fileName || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot + 1) : '';
  if (ext && EXT_MAP.has(ext)) {
    if (ext === 'svg') return 'xml';
    return EXT_MAP.get(ext)!;
  }
  if (!ext) {
    const head = String(firstLine || '').trimStart().slice(0, 160).toLowerCase();
    if (head.startsWith('<!doctype html') || head.startsWith('<html')) return 'html';
    if (head.startsWith('{') || head.startsWith('[')) return 'json';
  }
  return 'plaintext';
}

export function supportsPreview(lang: string): boolean {
  return !!getLang(lang).preview;
}

export function supportsOutline(lang: string): boolean {
  return lang === 'markdown' || lang === 'plaintext';
}

export function previewKind(lang: string): 'markdown' | 'html' | 'txt' | 'json' | 'jsonc' | 'csv' | 'tsv' | null {
  if (lang === 'plaintext') return 'txt';
  if (lang === 'markdown' || lang === 'html' || lang === 'json' || lang === 'jsonc' || lang === 'csv' || lang === 'tsv') return lang;
  return null;
}

export function defaultWrapFor(lang: string, wrapByDefault: boolean): boolean {
  const info = getLang(lang);
  if (info.id === 'log') return true;
  return info.wrapByDefault && wrapByDefault;
}