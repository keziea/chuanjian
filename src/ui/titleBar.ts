import type { App } from '../app';
import { esc } from './dom';
import { icon, brandMark } from './icons';
import { getLang } from '../core/languages';

export function renderTitleBar(app: App): string {
  const tabsHtml = app.tabs.map((t) => {
    const lang = getLang(t.language);
    const active = t.id === app.activeId;
    return `<div class="tab${active ? ' is-active' : ''}${t.dirty ? ' is-dirty' : ''}" role="tab" aria-selected="${active}" data-action="tab.activate" data-tab-id="${esc(t.id)}" title="${esc(t.path || t.name)}" style="--lang-color:${lang.color}">
      <span class="tab-dot" style="background:${lang.color}"></span>
      <span class="tab-name">${esc(t.name)}</span>
      ${t.mode === 'huge' ? '<span class="tab-mode">极速</span>' : ''}
      <span class="tab-dirty" aria-label="未保存"></span>
      <button class="tab-close" type="button" data-action="tab.close" data-tab-id="${esc(t.id)}" aria-label="关闭 ${esc(t.name)}" title="关闭 (Ctrl+W)">${icon('close', 12)}</button>
    </div>`;
  }).join('');

  return `<header class="titlebar" id="titlebar">
    <div class="brand no-drag" data-action="ui.about" title="关于川笺">
      ${brandMark(26)}
      <span class="brand-word">川笺</span>
    </div>
    <div class="tabs" id="tabs" role="tablist" aria-label="已打开文档">${tabsHtml}</div>
    <button class="tab-new no-drag" type="button" data-action="file.new" aria-label="新建文档" title="新建文档 (Ctrl+N)">${icon('plus', 15)}</button>
    <div class="titlebar-drag"></div>
    <div class="title-actions no-drag">
      <button class="title-btn" type="button" data-action="ui.commandPalette" aria-label="命令面板" title="命令面板 (Ctrl+Shift+P)">${icon('command', 17)}</button>
      <button class="title-btn" type="button" data-action="popover.theme" aria-label="切换主题" title="切换主题">${icon('palette', 17)}</button>
      <span class="title-sep"></span>
      <button class="win-btn" type="button" data-win="minimize" aria-label="最小化" title="最小化">${icon('minimize', 15)}</button>
      <button class="win-btn" type="button" data-win="maximize" aria-label="${app.isMaximized ? '还原' : '最大化'}" title="${app.isMaximized ? '还原' : '最大化'}">${icon(app.isMaximized ? 'restore' : 'maximize', app.isMaximized ? 13 : 14)}</button>
      <button class="win-btn win-close" type="button" data-win="close" aria-label="关闭" title="关闭">${icon('close', 16)}</button>
    </div>
  </header>`;
}