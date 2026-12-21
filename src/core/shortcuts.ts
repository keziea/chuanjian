import type { App } from '../app';

export interface ShortcutRow { keys: string; label: string; }
export interface ShortcutSection { title: string; rows: ShortcutRow[]; }

/** 供「键盘快捷键」弹窗与文档对照使用（与实际分派保持一致）。 */
export const SHORTCUT_SECTIONS: ShortcutSection[] = [
  {
    title: '文件与标签',
    rows: [
      { keys: 'Ctrl + N', label: '新建文档' },
      { keys: 'Ctrl + O', label: '打开文件…' },
      { keys: 'Ctrl + S', label: '保存' },
      { keys: 'Ctrl + Shift + S', label: '另存为…' },
      { keys: 'Ctrl + W', label: '关闭当前标签' },
      { keys: 'Ctrl + Tab / Ctrl + Shift + Tab', label: '下一个 / 上一个标签' },
      { keys: 'Ctrl + 1 … 9', label: '跳到第 1…9 个标签' },
    ],
  },
  {
    title: '编辑',
    rows: [
      { keys: 'Ctrl + Z', label: '撤销' },
      { keys: 'Ctrl + Y / Ctrl + Shift + Z', label: '重做' },
      { keys: 'Ctrl + X / C / V', label: '剪切 / 复制 / 粘贴（无选区复制当前行）' },
      { keys: 'Ctrl + A', label: '全选' },
      { keys: 'Alt + Z', label: '自动换行 开 / 关' },
      { keys: 'Esc', label: '关闭浮层 / 查找条；否则退出专注模式' },
    ],
  },
  {
    title: '查找',
    rows: [
      { keys: 'Ctrl + F', label: '查找' },
      { keys: 'Ctrl + H', label: '查找并替换' },
      { keys: 'F3 / Shift + F3', label: '下一个 / 上一个命中' },
      { keys: 'Enter / Shift + Enter（查找框内）', label: '下一个 / 上一个命中' },
      { keys: 'Ctrl + G', label: '跳转到行…' },
    ],
  },
  {
    title: '视图与主题',
    rows: [
      { keys: 'Ctrl + B', label: '显示 / 隐藏侧栏' },
      { keys: 'Ctrl + E', label: '显示 / 隐藏预览' },
      { keys: 'Ctrl + Shift + F', label: '进入 / 退出专注模式' },
      { keys: 'Ctrl + = / Ctrl + -', label: '放大 / 缩小字号' },
      { keys: 'Ctrl + 0', label: '重置字号' },
    ],
  },
  {
    title: '面板与帮助',
    rows: [
      { keys: 'Ctrl + Shift + P', label: '命令面板' },
      { keys: 'Ctrl + P', label: '快速打开…' },
      { keys: 'Ctrl + ,', label: '设置…' },
      { keys: 'F1 / Ctrl + /', label: '键盘快捷键' },
      { keys: '↑ ↓ / Enter / Esc（弹层内）', label: '移动选中 / 执行 / 关闭' },
    ],
  },
  {
    title: '编辑器内',
    rows: [
      { keys: 'Enter', label: '换行（代码类文件自动缩进）' },
      { keys: 'Tab / Shift + Tab', label: '缩进 / 反缩进（多行选区整体缩进）' },
      { keys: 'Home / End', label: '视觉行首 / 行尾' },
      { keys: 'Ctrl + Home / End', label: '文档首 / 尾' },
      { keys: 'PgUp / PgDn', label: '上 / 下一页' },
      { keys: '方向键（+ Shift）', label: '移动光标（扩展选区）' },
      { keys: 'Shift + 滚轮', label: '不换行时水平滚动' },
      { keys: '双击 / 三击 / 行号槽单击', label: '选词 / 选整行 / 选整行' },
    ],
  },
];

export type ShortcutMatch =
  | { kind: 'command'; id: string }
  | { kind: 'action'; action: 'tabIndex' | 'findNext' | 'findPrev'; value?: number };

/** 只做按键 → 命令/动作的映射，不访问应用状态。 */
export function matchShortcut(e: KeyboardEvent): ShortcutMatch | null {
  const key = (e.key || '').toLowerCase();
  const code = e.code || '';
  const ctrl = e.ctrlKey || e.metaKey;
  const shift = e.shiftKey;
  const alt = e.altKey;

  // 功能键（不依赖 Ctrl）
  if (!ctrl && !alt && key === 'f1') return { kind: 'command', id: 'ui.shortcuts' };
  if (!ctrl && !alt && key === 'f3') {
    return shift ? { kind: 'action', action: 'findPrev' } : { kind: 'action', action: 'findNext' };
  }
  if (alt && !ctrl && !shift && key === 'z') return { kind: 'command', id: 'view.toggleWrap' };
  if (!ctrl) return null;

  // Ctrl+Shift+…
  if (shift && !alt) {
    if (key === 's') return { kind: 'command', id: 'file.saveAs' };
    if (key === 'p') return { kind: 'command', id: 'ui.commandPalette' };
    if (key === 'f') return { kind: 'command', id: 'view.focusMode' };
    if (key === 'z') return { kind: 'command', id: 'edit.redo' };
    if (key === 'tab') return { kind: 'command', id: 'file.prevTab' };
  }
  // Ctrl+数字：跳到第 n 个标签
  if (!shift && !alt && (code.startsWith('Digit') || /^[1-9]$/.test(key))) {
    const digit = code.startsWith('Digit') ? Number(code.slice(5)) : Number(key);
    if (digit >= 1 && digit <= 9) return { kind: 'action', action: 'tabIndex', value: digit };
    return null;
  }
  if (alt) return null;

  if (key === 'tab') return { kind: 'command', id: 'file.nextTab' };
  if (key === ',') return { kind: 'command', id: 'ui.settings' };
  if (key === '/' || code === 'Slash') return { kind: 'command', id: 'ui.shortcuts' };
  if (key === '=' || key === '+' || code === 'Equal' || code === 'NumpadAdd') return { kind: 'command', id: 'view.zoomIn' };
  if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') return { kind: 'command', id: 'view.zoomOut' };
  if (key === '0' || code === 'Digit0' || code === 'Numpad0') return { kind: 'command', id: 'view.zoomReset' };

  switch (key) {
    case 'n': return { kind: 'command', id: 'file.new' };
    case 'o': return { kind: 'command', id: 'file.open' };
    case 's': return { kind: 'command', id: 'file.save' };
    case 'w': return { kind: 'command', id: 'file.closeTab' };
    case 'z': return { kind: 'command', id: 'edit.undo' };
    case 'y': return { kind: 'command', id: 'edit.redo' };
    case 'f': return { kind: 'command', id: 'edit.find' };
    case 'h': return { kind: 'command', id: 'edit.replace' };
    case 'g': return { kind: 'command', id: 'edit.gotoLine' };
    case 'b': return { kind: 'command', id: 'view.toggleSidebar' };
    case 'e': return { kind: 'command', id: 'view.togglePreview' };
    case 'p': return { kind: 'command', id: 'ui.quickOpen' };
    default: return null;
  }
}

function activeElementInfo(): { isInput: boolean; inFind: boolean; inEditor: boolean } {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return { isInput: false, inFind: false, inEditor: false };
  const inFind = !!(el.closest && el.closest('.findbar'));
  const inEditor = el.classList.contains('ed-ime');
  const tag = el.tagName;
  const isInput = !inEditor && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable);
  return { isInput, inFind, inEditor };
}

/** 输入框聚焦时仍允许的应用级命令（其余 Ctrl+A/C/V/X/Z 等保持原生行为）。 */
const ALLOWED_WHILE_INPUT = new Set([
  'file.save', 'file.saveAs', 'file.open', 'file.new',
  'edit.find', 'edit.replace', 'edit.gotoLine',
  'ui.commandPalette', 'ui.quickOpen', 'ui.shortcuts', 'ui.settings',
  'view.toggleSidebar', 'view.togglePreview', 'view.zoomIn', 'view.zoomOut', 'view.zoomReset',
  'file.nextTab', 'file.prevTab',
]);

/**
 * 全局快捷键分派（由 App 的 window keydown 在弹层按键处理之后调用）。
 * 返回 true 表示已消费并阻止默认行为。
 */
export function handleGlobalKeydown(e: KeyboardEvent, app: App): boolean {
  if (e.defaultPrevented) return false;
  if (app.isOverlayOpen()) return false; // 弹层自己处理按键
  const m = matchShortcut(e);
  if (!m) return false;
  const info = activeElementInfo();

  if (m.kind === 'action') {
    if (m.action === 'findNext' || m.action === 'findPrev') {
      if (!app.find.open) return false;
      if (e.ctrlKey || e.altKey) return false;
      e.preventDefault();
      app.findStep(m.action === 'findNext' ? 1 : -1);
      return true;
    }
    if (m.action === 'tabIndex') {
      if (info.isInput) return false;
      e.preventDefault();
      app.activateTabIndex((m.value || 1) - 1);
      return true;
    }
    return false;
  }

  if (info.isInput && !ALLOWED_WHILE_INPUT.has(m.id)) return false;
  if (info.inFind && (e.key === 'Enter')) return false; // 查找框 Enter 由 App 的查找键盘处理

  e.preventDefault();
  e.stopPropagation();
  if (e.repeat && (m.id === 'file.save' || m.id === 'file.saveAs' || m.id === 'file.open' || m.id === 'file.new' || m.id === 'file.closeTab')) {
    return true;
  }
  void app.runCommand(m.id);
  return true;
}

export { activeElementInfo };