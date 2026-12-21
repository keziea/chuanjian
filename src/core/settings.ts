import type { EditorSettings, FontFamilyId, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'warm',
  fontFamily: 'serif',
  fontSize: 17,
  lineHeight: 1.9,
  paperWidth: 'wide',
  showLineNumbers: true,
  letterSpacing: 0,
  tabSize: 4,
  wrapByDefault: true,
  typewriter: false,
  autoSaveDraft: true,
  dailyGoal: 2000,
};

const VALID_THEMES = ['warm', 'xuan', 'mist', 'sakura', 'pine', 'night'];
const VALID_FONTS = ['serif', 'sans', 'mono'];
const VALID_PAPERS = ['wide', 'medium', 'narrow'];

function clampNum(v: any, lo: number, hi: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

/** 把外部（store、旧版本）传来的设置规整为合法值，保证后续代码无需重复兜底。 */
export function normalizeSettings(raw: any): Settings {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_SETTINGS;
  const fontSize = Math.round(clampNum(r.fontSize, 13, 28, d.fontSize));
  const lineHeight = Math.round(clampNum(r.lineHeight, 1.4, 2.2, d.lineHeight) * 20) / 20;
  const letterSpacing = Math.round(clampNum(r.letterSpacing, 0, 0.05, d.letterSpacing) * 1000) / 1000;
  const tabSize = [2, 4, 8].includes(Number(r.tabSize)) ? Number(r.tabSize) : d.tabSize;
  return {
    theme: VALID_THEMES.includes(r.theme) ? r.theme : d.theme,
    fontFamily: VALID_FONTS.includes(r.fontFamily) ? r.fontFamily : d.fontFamily,
    fontSize,
    lineHeight,
    paperWidth: VALID_PAPERS.includes(r.paperWidth) ? r.paperWidth : d.paperWidth,
    showLineNumbers: typeof r.showLineNumbers === 'boolean' ? r.showLineNumbers : d.showLineNumbers,
    letterSpacing,
    tabSize,
    wrapByDefault: typeof r.wrapByDefault === 'boolean' ? r.wrapByDefault : d.wrapByDefault,
    typewriter: typeof r.typewriter === 'boolean' ? r.typewriter : d.typewriter,
    autoSaveDraft: typeof r.autoSaveDraft === 'boolean' ? r.autoSaveDraft : d.autoSaveDraft,
    dailyGoal: Math.round(clampNum(r.dailyGoal, 200, 20000, d.dailyGoal) / 100) * 100,
  };
}

export const FONT_STACKS: Record<FontFamilyId, string> = {
  serif: '"Source Han Serif SC", "Noto Serif CJK SC", "SimSun", "STSong", "Songti SC", serif',
  sans: '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif',
  mono: '"Cascadia Mono", "Cascadia Code", "Consolas", "Sarasa Mono SC", "Microsoft YaHei", monospace',
};

export const FONT_OPTIONS: Array<{ id: FontFamilyId; name: string; sample: string }> = [
  { id: 'serif', name: '宋体笺', sample: '字' },
  { id: 'sans', name: '黑体笺', sample: '字' },
  { id: 'mono', name: '等宽笺', sample: '字' },
];

export function editorSettingsFrom(s: Settings): EditorSettings {
  return {
    fontSize: s.fontSize,
    fontFamily: s.fontFamily,
    lineHeight: s.lineHeight,
    paperWidth: s.paperWidth,
    showLineNumbers: s.showLineNumbers,
    letterSpacing: s.letterSpacing,
    tabSize: s.tabSize,
    typewriter: s.typewriter,
    focusDim: false,
  };
}

/** 把设置写到 :root CSS 变量；主题变量由 data-theme 控制。 */
export function applyCssSettings(s: Settings): void {
  const root = document.documentElement;
  root.style.setProperty('--ed-font-size', `${s.fontSize}px`);
  root.style.setProperty('--ed-font-family', FONT_STACKS[s.fontFamily]);
  root.style.setProperty('--ed-line-height', String(s.lineHeight));
  root.style.setProperty('--ed-letter-spacing', `${s.letterSpacing}em`);
  root.dataset.paperWidth = s.paperWidth;
  root.dataset.fontFamily = s.fontFamily;
}