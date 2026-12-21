import type { App } from '../app';
import type { ThemeId } from './types';
import { THEMES } from './themes';

export type CommandGroup = '文件' | '编辑' | '查找' | '视图' | '主题' | '文本工具' | '帮助';

export interface Command {
  id: string;
  title: string;
  group: CommandGroup;
  shortcut?: string;
  icon?: string;
  keywords?: string;
  enabled?: () => boolean;
  disabledReason?: () => string;
  run: () => void | Promise<void>;
}

const REDO_DISABLED = '没有可重做的操作';

function editEnabled(app: App): boolean {
  return app.canEdit();
}
function editReason(): string {
  return '极速模式只读，点击「载入完整编辑」后可修改';
}

export function buildCommands(app: App): Command[] {
  const cmds: Command[] = [
    // ---------------- 文件 ----------------
    { id: 'file.new', title: '新建文档', group: '文件', shortcut: 'Ctrl+N', icon: 'plus', keywords: 'new file untitled xinjian', run: () => app.newFile() },
    { id: 'file.open', title: '打开文件…', group: '文件', shortcut: 'Ctrl+O', icon: 'folderOpen', keywords: 'open file dakai', run: () => app.openFiles() },
    { id: 'file.save', title: '保存', group: '文件', shortcut: 'Ctrl+S', icon: 'save', keywords: 'save baocun', enabled: () => app.hasTab() && app.activeTab!.mode === 'full', disabledReason: () => (app.hasTab() ? '极速模式只读，无法保存' : '没有打开的标签'), run: async () => { await app.saveActive(false); } },
    { id: 'file.saveAs', title: '另存为…', group: '文件', shortcut: 'Ctrl+Shift+S', icon: 'save', keywords: 'save as lingcunwei', enabled: () => app.hasTab() && app.activeTab!.mode === 'full', disabledReason: editReason, run: async () => { await app.saveActive(true); } },
    { id: 'file.closeTab', title: '关闭当前标签', group: '文件', shortcut: 'Ctrl+W', icon: 'x', keywords: 'close tab guanbi', enabled: () => app.hasTab(), run: () => app.closeTab(app.activeId) },
    { id: 'file.nextTab', title: '下一个标签', group: '文件', shortcut: 'Ctrl+Tab', keywords: 'next tab', enabled: () => app.tabs.length > 1, run: () => app.nextTab(1) },
    { id: 'file.prevTab', title: '上一个标签', group: '文件', shortcut: 'Ctrl+Shift+Tab', keywords: 'prev tab', enabled: () => app.tabs.length > 1, run: () => app.nextTab(-1) },
    { id: 'file.reload', title: '从磁盘重新载入', group: '文件', icon: 'refresh', keywords: 'reload refresh chongxin zairu', enabled: () => !!app.activeTab?.path, run: () => app.reloadActive() },
    { id: 'file.reveal', title: '在资源管理器中显示', group: '文件', icon: 'external', keywords: 'reveal explorer folder ziyuan', enabled: () => !!app.activeTab?.path, run: () => app.revealActive() },
    { id: 'session.loadAll', title: '载入完整编辑', group: '文件', icon: 'zap', keywords: 'load all huge edit jisu', enabled: () => app.activeTab?.mode === 'huge' && !!app.activeTab?.canLoadAll, disabledReason: () => '超过 128 MiB 的文件为保证不卡顿仅支持极速查看', run: () => app.loadAllForActiveTab() },

    // ---------------- 编辑 ----------------
    { id: 'edit.undo', title: '撤销', group: '编辑', shortcut: 'Ctrl+Z', icon: 'undo', keywords: 'undo chexiao', enabled: () => app.canUndo(), run: () => app.undo() },
    { id: 'edit.redo', title: '重做', group: '编辑', shortcut: 'Ctrl+Y', icon: 'redo', keywords: 'redo chongzuo', enabled: () => app.canRedo(), disabledReason: () => REDO_DISABLED, run: () => app.redo() },
    { id: 'edit.cut', title: '剪切', group: '编辑', shortcut: 'Ctrl+X', icon: 'scissors', keywords: 'cut jianqie', enabled: () => app.hasTab() && app.activeTab!.mode === 'full', disabledReason: editReason, run: () => app.cut() },
    { id: 'edit.copy', title: '复制', group: '编辑', shortcut: 'Ctrl+C', icon: 'copy', keywords: 'copy fuzhi', enabled: () => app.hasTab(), run: () => app.copy() },
    { id: 'edit.paste', title: '粘贴', group: '编辑', shortcut: 'Ctrl+V', icon: 'clipboard', keywords: 'paste zhantie', enabled: () => app.hasTab() && app.activeTab!.mode === 'full', disabledReason: editReason, run: () => app.paste() },
    { id: 'edit.selectAll', title: '全选', group: '编辑', shortcut: 'Ctrl+A', icon: 'selectAll', keywords: 'select all quanxuan', enabled: () => app.hasTab() && app.activeTab!.mode === 'full', disabledReason: () => '极速模式只读，Ctrl+C 可复制当前可见行', run: () => app.selectAll() },

    // ---------------- 查找 ----------------
    { id: 'edit.find', title: '查找', group: '查找', shortcut: 'Ctrl+F', icon: 'search', keywords: 'find search chazhao', enabled: () => app.hasTab(), run: () => app.openFind(false) },
    { id: 'edit.replace', title: '替换', group: '查找', shortcut: 'Ctrl+H', icon: 'replace', keywords: 'replace tihuan', enabled: () => app.hasTab() && app.activeTab!.mode === 'full', disabledReason: editReason, run: () => app.openFind(true) },
    { id: 'edit.gotoLine', title: '跳转到行…', group: '查找', shortcut: 'Ctrl+G', icon: 'listOrdered', keywords: 'goto line jump tiaozhuan', enabled: () => app.hasTab(), run: () => app.openGotoLine() },

    // ---------------- 视图 ----------------
    { id: 'view.toggleSidebar', title: '显示/隐藏侧栏', group: '视图', shortcut: 'Ctrl+B', icon: 'sidebar', keywords: 'sidebar toggle cemianlan', enabled: () => !app.focusMode, run: () => app.toggleSidebar() },
    { id: 'view.togglePreview', title: '显示/隐藏预览', group: '视图', shortcut: 'Ctrl+E', icon: 'eye', keywords: 'preview yulan', enabled: () => app.canPreview(), disabledReason: () => (app.hasTab() ? '当前格式或模式不支持预览' : '没有打开的标签'), run: () => app.togglePreview() },
    { id: 'view.toggleWrap', title: '自动换行 开/关', group: '视图', shortcut: 'Alt+Z', icon: 'wrap', keywords: 'wrap huanhang', enabled: () => editEnabled(app), disabledReason: editReason, run: () => app.toggleWrap() },
    { id: 'view.zoomIn', title: '放大字号', group: '视图', shortcut: 'Ctrl+=', icon: 'zoomIn', keywords: 'zoom in fangda', run: () => app.zoomIn() },
    { id: 'view.zoomOut', title: '缩小字号', group: '视图', shortcut: 'Ctrl+-', icon: 'zoomOut', keywords: 'zoom out suoxiao', run: () => app.zoomOut() },
    { id: 'view.zoomReset', title: '重置字号', group: '视图', shortcut: 'Ctrl+0', icon: 'zoomReset', keywords: 'zoom reset chongzhi', run: () => app.zoomReset() },
    { id: 'view.focusMode', title: '进入/退出专注模式', group: '视图', shortcut: 'Ctrl+Shift+F', icon: 'focus', keywords: 'focus mode zhuanzhu', run: () => app.toggleFocusMode() },
    { id: 'view.typewriter', title: '打字机滚动 开/关', group: '视图', icon: 'typewriter', keywords: 'typewriter daziji', enabled: () => editEnabled(app), disabledReason: editReason, run: () => app.toggleTypewriter() },
    { id: 'view.outline', title: '切换到大纲', group: '视图', icon: 'list', keywords: 'outline dagang', run: () => app.showOutline() },

    // ---------------- 文本工具 ----------------
    ...toolCommand('edit.upper', '转为大写', 'upper', 'uppercase daxie', []),
    ...toolCommand('edit.lower', '转为小写', 'lower', 'lowercase xiaoxie', []),
    ...toolCommand('edit.title', '标题式（词首大写）', 'title', 'title case biaotishi', []),
    ...toolCommand('edit.sortAsc', '行升序排序', 'sortAsc', 'sort asc line hang paixu', ['行处理']),
    ...toolCommand('edit.sortDesc', '行降序排序', 'sortDesc', 'sort desc line hang paixu', ['行处理']),
    ...toolCommand('edit.dedupe', '行去重', 'dedupe', 'dedupe unique quchong', ['行处理']),
    ...toolCommand('edit.removeEmpty', '去掉空行', 'removeEmpty', 'remove empty lines konghang', ['行处理']),
    ...toolCommand('edit.trimTrailing', '修剪行尾空白', 'trimTrailing', 'trim trailing xijian', ['行处理']),
    ...toolCommand('edit.formatJson', '格式化 JSON', 'formatJson', 'format json beautify', ['数据']),
    ...toolCommand('edit.minifyJson', '压缩 JSON', 'minifyJson', 'minify json compress', ['数据']),
    ...toolCommand('edit.base64Encode', 'Base64 编码', 'base64Encode', 'base64 encode', ['数据']),
    ...toolCommand('edit.base64Decode', 'Base64 解码', 'base64Decode', 'base64 decode', ['数据']),
    ...toolCommand('edit.insertDateTime', '插入日期时间', 'insertDateTime', 'datetime date time riqi', ['其他']),

    // ---------------- 主题 ----------------
    ...THEMES.map((t): Command => ({
      id: `theme.${t.id}`,
      title: `主题：${t.name}`,
      group: '主题',
      keywords: `theme ${t.id} zhuti ${t.tagline}`,
      run: () => app.setTheme(t.id as ThemeId),
    })),

    // ---------------- 帮助 ----------------
    { id: 'ui.commandPalette', title: '命令面板', group: '帮助', shortcut: 'Ctrl+Shift+P', icon: 'command', keywords: 'command palette mingling', run: () => app.openPalette() },
    { id: 'ui.quickOpen', title: '快速打开…', group: '帮助', shortcut: 'Ctrl+P', icon: 'zap', keywords: 'quick open kuaisu', run: () => app.openQuickOpen() },
    { id: 'ui.settings', title: '设置…', group: '帮助', shortcut: 'Ctrl+,', icon: 'settings', keywords: 'settings preferences shezhi', run: () => app.openSettings() },
    { id: 'ui.shortcuts', title: '键盘快捷键', group: '帮助', shortcut: 'F1', icon: 'keyboard', keywords: 'shortcuts keys kuaijiejian', run: () => app.openShortcuts() },
    { id: 'ui.about', title: '关于川笺', group: '帮助', icon: 'info', keywords: 'about version guanyu', run: () => app.openAbout() },
  ];

  function toolCommand(id: string, title: string, tool: string, keywords: string, tags: string[]): Command[] {
    return [{
      id, title, group: '文本工具', keywords: `${keywords} ${tags.join(' ')}`, icon: 'wand',
      enabled: () => editEnabled(app), disabledReason: editReason,
      run: () => app.transformSelection(tool, title),
    }];
  }

  return cmds;
}

export const COMMAND_GROUPS: CommandGroup[] = ['文件', '编辑', '查找', '视图', '文本工具', '主题', '帮助'];

/** 子序列模糊匹配：忽略大小写；空查询返回 true。 */
export function fuzzyMatch(text: string, query: string): boolean {
  if (!query) return true;
  const t = text.toLowerCase();
  const q = query.toLowerCase().trim();
  if (!q) return true;
  if (t.includes(q)) return true;
  let i = 0;
  for (let j = 0; j < t.length && i < q.length; j++) {
    if (t[j] === q[i]) i++;
    if (q[i] === ' ') i++;
  }
  return i >= q.length;
}