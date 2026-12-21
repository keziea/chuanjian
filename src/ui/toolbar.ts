import type { App } from '../app';
import { icon } from './icons';
import { esc } from './dom';

export function renderToolbar(app: App): string {
  const btn = (id: string, title: string, ico: string, extra: { active?: boolean; label?: string; caret?: boolean; titleSuffix?: string } = {}) => {
    const cmd = app.getCommand(id);
    const enabled = app.commandEnabled(id);
    const reason = !enabled ? app.commandDisabledReason(id) : '';
    const shortcut = cmd?.shortcut ? ` (${cmd.shortcut})` : '';
    const tip = `${title}${shortcut}${!enabled && reason ? ' · ' + reason : ''}${extra.titleSuffix || ''}`;
    return `<button class="tb-btn${extra.active ? ' is-active' : ''}${extra.label ? ' tb-btn-label' : ''}${extra.caret ? ' has-caret' : ''}" type="button" data-action="${esc(id)}"${enabled ? '' : ' disabled'} aria-label="${esc(title)}" title="${esc(tip)}"${extra.active ? ' aria-pressed="true"' : ''}>
      ${icon(ico, 18)}${extra.label ? `<span class="tb-label">${esc(extra.label)}</span>` : ''}${extra.caret ? icon('chevronDown', 13) : ''}
    </button>`;
  };
  const sep = '<span class="tb-sep" aria-hidden="true"></span>';
  const tab = app.activeTab;
  const wrapOn = !!tab && tab.mode === 'full' && tab.wrap;
  const previewOn = !!tab && tab.previewOpen;

  return `<div class="toolbar" id="toolbar" role="toolbar" aria-label="主工具栏">
    <div class="tb-group">
      ${btn('view.toggleSidebar', app.sidebarCollapsed ? '显示侧栏' : '隐藏侧栏', 'sidebar', { active: !app.sidebarCollapsed })}
      ${btn('file.new', '新建文档', 'plus')}
      ${btn('file.open', '打开文件', 'folderOpen')}
      ${btn('file.save', '保存', 'save')}
    </div>
    ${sep}
    <div class="tb-group">
      ${btn('edit.undo', '撤销', 'undo')}
      ${btn('edit.redo', '重做', 'redo')}
      ${btn('edit.find', '查找', 'search')}
      ${btn('edit.gotoLine', '跳转到行', 'listOrdered')}
    </div>
    ${sep}
    <div class="tb-group">
      ${btn('view.toggleWrap', '自动换行', 'wrap', { active: wrapOn })}
      ${btn('view.togglePreview', '预览', 'eye', { active: previewOn })}
    </div>
    <div class="tb-spacer"></div>
    <div class="tb-group tb-right">
      <button class="tb-btn tb-btn-label tb-tools${app.popover?.type === 'tools' ? ' is-active' : ''}" type="button" data-action="popover.tools" aria-label="文本工具" aria-haspopup="menu" title="文本工具">
        ${icon('wand', 17)}<span class="tb-label">工具</span>${icon('chevronDown', 13)}
      </button>
      ${btn('view.focusMode', '专注模式', 'focus', { active: app.focusMode })}
      ${btn('ui.settings', '设置', 'settings')}
    </div>
  </div>`;
}

/** 工具栏右侧保留给未来扩展的文档模式提示（当前为空字符串）。 */
export function toolbarModeHint(app: App): string {
  const tab = app.activeTab;
  if (!tab) return '';
  return tab.mode === 'huge' ? '极速只读' : '可编辑';
}