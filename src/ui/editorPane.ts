import type { App } from '../app';
import { esc, shortPath } from './dom';
import { getLang, ENCODING_NAMES, languageName } from '../core/languages';
import { formatSize } from '../core/tab';

/** 编辑纸面顶部的文档信息条（文件名、语言、编码、换行、路径）。 */
export function renderPaperHeader(app: App): string {
  const tab = app.activeTab;
  if (!tab) return '';
  const lang = getLang(tab.language);
  return `<div class="paper-head" id="paper-head">
    <div class="paper-file">
      <span class="lang-dot" style="background:${lang.color}"></span>
      <span class="paper-name" title="${esc(tab.path || tab.name)}">${esc(tab.name)}</span>
      ${tab.dirty ? '<span class="paper-dirty" title="有未保存的修改">未保存</span>' : ''}
      <span class="paper-size">${esc(formatSize(tab.size))}</span>
    </div>
    <div class="paper-meta">
      <span class="meta-chip">${esc(languageName(tab.language))}</span>
      <span class="meta-chip">${esc(ENCODING_NAMES[tab.encoding] || tab.encoding)}</span>
      <span class="meta-chip">${esc(tab.eol)}</span>
      ${tab.mode === 'huge' ? '<span class="meta-chip meta-huge">极速只读</span>' : ''}
      <span class="paper-path" title="${esc(tab.path || '尚未保存到磁盘（关闭前会询问是否保存）')}">${esc(tab.path ? shortPath(tab.path, 64) : '尚未保存到磁盘')}</span>
    </div>
  </div>`;
}

/** 无标签时的占位（欢迎页由 welcome.ts 渲染）。 */
export function renderEditorEmpty(): string {
  return '<div class="editor-empty"></div>';
}