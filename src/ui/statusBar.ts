import type { App } from '../app';
import { esc } from './dom';
import { icon } from './icons';
import { ENCODING_NAMES, languageName } from '../core/languages';
import { THEME_MAP } from '../core/themes';
import { fmtCount } from '../core/wordCount';
import { titleCase } from '../core/textTools';

export interface StatusSnapshot {
  hasTab: boolean;
  mode: 'full' | 'huge' | 'none';
  hugeIndexed: boolean;
  hugeProgress: number;
  line: number;
  col: number;
  selected: number;
  words: number;
  lines: number;
  zoomPct: number;
  scrollPct: number;
}

export function renderStatusBar(app: App): string {
  const s: StatusSnapshot = app.getStatusSnapshot();
  const tab = app.activeTab;
  const theme = THEME_MAP.get(app.settings.theme) || THEME_MAP.get('warm')!;
  const modeBadge = s.mode === 'huge'
    ? `<span class="mode-badge mode-huge">${s.hugeIndexed ? '极速模式 · 只读' : `极速模式 · 索引 ${Math.round(s.hugeProgress * 100)}%`}</span>`
    : s.mode === 'full' ? '<span class="mode-badge mode-edit">可编辑</span>' : '<span class="mode-badge mode-idle">就绪</span>';

  const statusText = app.saveFailed ? '保存失败，请检查磁盘空间或权限' : (app.statusMessage || app.defaultSaveHint());
  const center = s.hasTab
    ? `<span class="st-item" id="st-cursor">${s.selected > 0 ? `已选 ${fmtCount(s.selected)} 字符` : `行 ${fmtCount(s.line)}，列 ${fmtCount(s.col)}`}</span>
       <span class="st-dot">·</span><span class="st-item">${fmtCount(s.words)} 字</span>
       <span class="st-dot">·</span><span class="st-item">${fmtCount(s.lines)} 行</span>
       <span class="st-dot">·</span><span class="st-item">${s.zoomPct}%</span>
       ${s.mode === 'huge' && !s.hugeIndexed ? `<span class="st-dot">·</span><span class="st-item st-warn">按比例浏览</span>` : ''}`
    : '<span class="st-item">打开或新建一份文书，开始从容落笔</span>';

  const right = s.hasTab && tab
    ? `<button class="st-chip" type="button" data-action="status.encoding" title="切换文件编码（重新读取）" aria-label="编码 ${esc(ENCODING_NAMES[tab.encoding] || tab.encoding)}">${esc(ENCODING_NAMES[tab.encoding] || tab.encoding)}</button>
       <button class="st-chip${s.mode === 'huge' ? ' is-disabled' : ''}" type="button" data-action="status.eol" title="${s.mode === 'huge' ? '极速模式只读，不能切换换行风格' : '点击切换换行风格 LF / CRLF'}"${s.mode === 'huge' ? ' disabled' : ''} aria-label="换行风格 ${esc(tab.eol)}">${esc(tab.eol)}</button>
       <span class="st-dot">·</span><span class="st-item" title="阅读进度">${Math.round(s.scrollPct * 100)}%</span>
       <button class="st-chip st-theme-chip" type="button" data-action="popover.theme" title="切换主题" aria-label="当前主题 ${esc(theme.name)}"><span class="st-theme-dot" style="background:${theme.paper};border-color:${theme.accent}"></span>${esc(theme.name)}</button>`
    : `<button class="st-chip st-theme-chip" type="button" data-action="popover.theme" title="切换主题" aria-label="当前主题 ${esc(theme.name)}"><span class="st-theme-dot" style="background:${theme.paper};border-color:${theme.accent}"></span>${esc(theme.name)}</button>`;

  return `<footer class="statusbar" id="statusbar" role="status">
    <div class="st-left">${modeBadge}<span class="st-msg${app.saveFailed ? ' is-error' : ''}" id="st-message">${esc(statusText)}</span></div>
    <div class="st-center">${center}</div>
    <div class="st-right">${right}</div>
  </footer>`;
}