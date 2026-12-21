import type { App } from '../app';
import { esc } from './dom';
import { icon } from './icons';
import { THEMES } from '../core/themes';
import { ENCODING_LIST, ENCODING_NAMES } from '../core/languages';

export interface PopoverState {
  type: 'theme' | 'tools' | 'encoding';
  x: number;
  y: number;
}

const TOOL_DESC: Record<string, string> = {
  'edit.upper': '全部英文字母转为大写',
  'edit.lower': '全部英文字母转为小写',
  'edit.title': '每个英文单词首字母大写',
  'edit.sortAsc': '按行升序排列（中文按拼音）',
  'edit.sortDesc': '按行降序排列（中文按拼音）',
  'edit.dedupe': '保留首次出现的行，删除重复行',
  'edit.removeEmpty': '删除只有空白字符的行',
  'edit.trimTrailing': '去掉每行末尾的空格与 Tab',
  'edit.formatJson': '以 2 空格缩进重新排版 JSON',
  'edit.minifyJson': '压缩为一行 JSON',
  'edit.base64Encode': '把文本按 UTF-8 编为 Base64',
  'edit.base64Decode': '把 Base64 还原为文本',
  'edit.insertDateTime': '在光标处插入当前日期与时间',
};

const TOOL_GROUPS: Array<{ title: string; ids: string[] }> = [
  { title: '大小写', ids: ['edit.upper', 'edit.lower', 'edit.title'] },
  { title: '行处理', ids: ['edit.sortAsc', 'edit.sortDesc', 'edit.dedupe', 'edit.removeEmpty', 'edit.trimTrailing'] },
  { title: '数据', ids: ['edit.formatJson', 'edit.minifyJson', 'edit.base64Encode', 'edit.base64Decode'] },
  { title: '其他', ids: ['edit.insertDateTime'] },
];

export function renderPopover(app: App): string {
  const p = app.popover;
  if (!p) return '';
  let inner = '';
  if (p.type === 'theme') {
    inner = `<div class="popover-title">纸面主题<span>6 套</span></div>
      <div class="theme-pop-list">
        ${THEMES.map((t) => {
          const on = app.settings.theme === t.id;
          return `<button class="theme-pop-item${on ? ' is-active' : ''}" type="button" data-action="theme.pick" data-id="${t.id}" aria-pressed="${on}">
            <span class="tp-swatch" style="background:${t.paper};color:${t.ink};border-color:${t.accent}">
              <span class="tp-aa" style="color:${t.ink}">字</span><span class="tp-acc" style="background:${t.accent}"></span>
            </span>
            <span class="tp-main"><span class="tp-name">${esc(t.name)}</span><span class="tp-tag">${esc(t.tagline)}</span></span>
            <span class="tp-check">${on ? icon('check', 15) : ''}</span>
          </button>`;
        }).join('')}
      </div>`;
  } else if (p.type === 'tools') {
    const canEdit = !!app.activeTab && app.activeTab.mode === 'full';
    inner = `<div class="popover-title">文本工具<span>${canEdit ? '作用于选区，无选区则作用于全文' : '极速模式只读'}</span></div>
      <div class="tools-pop-list">
        ${TOOL_GROUPS.map((g) => `<div class="tool-group-label">${esc(g.title)}</div>${g.ids.map((id) => {
          const cmd = app.getCommand(id);
          const enabled = app.commandEnabled(id);
          return `<button class="tool-item" type="button" data-action="${esc(id)}"${enabled ? '' : ' disabled'} title="${esc(cmd?.title || id)}">
            <span class="tool-ico">${icon(cmd?.icon || 'wand', 15)}</span>
            <span class="tool-main"><span class="tool-name">${esc(cmd?.title || id)}</span><span class="tool-desc">${esc(TOOL_DESC[id] || '')}</span></span>
          </button>`;
        }).join('')}`).join('')}
      </div>`;
  } else {
    const tab = app.activeTab;
    inner = `<div class="popover-title">文件编码<span>重新读取</span></div>
      <div class="enc-pop-list">
        ${ENCODING_LIST.map((id) => {
          const on = tab?.encoding === id;
          return `<button class="enc-item${on ? ' is-active' : ''}" type="button" data-action="status.encoding.pick" data-encoding="${id}" aria-pressed="${on}">
            <span class="enc-name">${esc(ENCODING_NAMES[id] || id)}</span><span class="enc-radio">${on ? icon('check', 14) : ''}</span>
          </button>`;
        }).join('')}
      </div>
      <div class="popover-note">切换编码会按新编码重新读取磁盘文件；未保存的修改会先询问。</div>`;
  }
  return `<div class="popover-backdrop" data-action="popover.close"></div>
    <div class="popover popover-${p.type}" id="popover" role="menu" style="left:${p.x}px;top:${p.y}px">${inner}</div>`;
}