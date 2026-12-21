import type { App } from '../app';
import { esc } from './dom';
import { icon, brandMark } from './icons';

export interface PaletteItem {
  kind: 'command' | 'file' | 'tab';
  title: string;
  group?: string;
  hint?: string;
  shortcut?: string;
  icon?: string;
  disabled?: boolean;
  /** 命令 id / 标签 id / 文件路径 */
  value: string;
  /** 仅用于展示：当前项所属分组与上一项不同则为 true */
  groupStart?: boolean;
}

export function renderPaletteList(app: App): string {
  const items: PaletteItem[] = app.overlayItems;
  if (!items.length) {
    const isQuick = app.overlay === 'quickopen';
    return `<div class="palette-empty">
      <span class="palette-empty-ico">${icon(isQuick ? 'zap' : 'search', 22)}</span>
      <b>${isQuick ? '没有匹配的文件' : '没有找到匹配的命令'}</b>
      <span>${isQuick ? '换个关键词，或直接按 Esc 返回编辑器。' : '换个说法试试，例如「保存」「JSON」「主题」「专注」。'}</span>
    </div>`;
  }
  const shown = items.slice(0, 60);
  const parts: string[] = [];
  const isQuick = app.overlay === 'quickopen';
  for (let i = 0; i < shown.length; i++) {
    const it = shown[i];
    const active = i === app.overlayIndex;
    if (!isQuick && it.groupStart && it.group) {
      parts.push(`<div class="palette-group">${esc(it.group)}</div>`);
    }
    parts.push(`<div class="palette-item${active ? ' is-active' : ''}${it.disabled ? ' is-disabled' : ''}" role="option" aria-selected="${active}" data-action="palette.pick" data-idx="${i}">
      <span class="pi-ico">${icon(it.icon || (isQuick ? 'fileText' : 'circleDot'), 16)}</span>
      <span class="pi-main"><span class="pi-title">${esc(it.title)}</span>${it.hint ? `<span class="pi-hint">${esc(it.hint)}</span>` : ''}</span>
      ${!isQuick && it.group ? `<span class="pi-group">${esc(it.group)}</span>` : ''}
      ${it.disabled ? '<span class="pi-reason">不可用</span>' : ''}
      ${it.shortcut ? `<kbd class="pi-key">${esc(it.shortcut)}</kbd>` : ''}
    </div>`);
  }
  return parts.join('');
}

export function renderPalette(app: App): string {
  if (app.overlay !== 'palette' && app.overlay !== 'quickopen') return '';
  const isQuick = app.overlay === 'quickopen';
  const title = isQuick ? '快速打开' : '命令面板';
  const placeholder = isQuick ? '输入文件名或路径…' : '输入命令名称，例如「保存」「JSON」「主题」「专注」…';
  return `<div class="palette-backdrop" id="palette-backdrop">
    <div class="palette" id="palette" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="palette-input-row">
        ${icon(isQuick ? 'zap' : 'command', 18)}
        <input id="palette-input" type="text" placeholder="${esc(placeholder)}" value="${esc(app.overlayQuery)}" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="${title}" aria-controls="palette-list" />
        <kbd class="palette-esc">Esc</kbd>
      </div>
      <div class="palette-list" id="palette-list" role="listbox" aria-label="${title}结果">${renderPaletteList(app)}</div>
      <div class="palette-foot"><span>↑ ↓ 选择&nbsp;&nbsp;·&nbsp;&nbsp;Enter 执行&nbsp;&nbsp;·&nbsp;&nbsp;Esc 关闭</span><span class="palette-brand">${brandMark(15)}<span>川笺</span></span></div>
    </div>
  </div>`;
}

export function updatePaletteList(app: App): void {
  const list = document.getElementById('palette-list');
  if (!list) return;
  list.innerHTML = renderPaletteList(app);
  const act = list.querySelector('.palette-item.is-active') as HTMLElement | null;
  if (act) {
    if (typeof act.scrollIntoView === 'function') {
      act.scrollIntoView({ block: 'nearest' });
    }
  }
}

/** 选中项变化时只更新高亮与 aria，不重建列表。 */
export function syncPaletteActive(app: App): void {
  const list = document.getElementById('palette-list');
  if (!list) return;
  const nodes = Array.from(list.querySelectorAll('.palette-item')) as HTMLElement[];
  nodes.forEach((n, i) => {
    const on = i === app.overlayIndex;
    n.classList.toggle('is-active', on);
    n.setAttribute('aria-selected', String(on));
    if (on && typeof n.scrollIntoView === 'function') n.scrollIntoView({ block: 'nearest' });
  });
}