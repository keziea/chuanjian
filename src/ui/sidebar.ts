import type { App } from '../app';
import { esc, shortPath, dirOf, fmtRelative, fmtDuration } from './dom';
import { icon } from './icons';
import { getLang } from '../core/languages';
import { fmtCount } from '../core/wordCount';
import { formatSize } from '../core/tab';

export function renderSidebar(app: App): string {
  if (app.sidebarCollapsed) {
    return `<aside class="sidebar is-collapsed" id="sidebar" aria-hidden="true"></aside>`;
  }
  const isFiles = app.sidebarTab === 'files';
  const openPaths = new Set(app.tabs.map((t) => t.path).filter(Boolean).map((p) => String(p).toLowerCase()));
  const recents = app.recents.filter((r) => !openPaths.has(r.path.toLowerCase())).slice(0, 10);

  const openedHtml = app.tabs.length
    ? app.tabs.map((t) => {
        const lang = getLang(t.language);
        const active = t.id === app.activeId;
        return `<button class="side-file${active ? ' is-active' : ''}" type="button" data-action="tab.activate" data-tab-id="${esc(t.id)}" title="${esc(t.path || t.name)}">
          <span class="side-dot" style="background:${lang.color}"></span>
          <span class="side-name">${esc(t.name)}</span>
          ${t.mode === 'huge' ? '<span class="side-tag">极速</span>' : ''}
          ${t.dirty ? '<span class="side-dirty" aria-label="未保存"></span>' : ''}
        </button>`;
      }).join('')
    : '<div class="side-empty">还没有打开的文书</div>';

  const recentsHtml = recents.length
    ? recents.map((r) => {
        const lang = getLang(app.languageForPath(r.path));
        return `<div class="side-recent" role="button" tabindex="0" data-action="recent.open" data-path="${esc(r.path)}" title="${esc(r.path)}">
          <span class="side-dot" style="background:${lang.color}"></span>
          <span class="side-recent-main">
            <span class="side-name">${esc(r.name)}</span>
            <span class="side-sub">${esc(shortPath(dirOf(r.path), 30))} · ${esc(fmtRelative(r.openedAt || r.mtimeMs))}</span>
          </span>
          <button class="side-remove" type="button" data-action="recent.remove" data-path="${esc(r.path)}" aria-label="从最近列表移除 ${esc(r.name)}" title="从最近列表移除">${icon('x', 12)}</button>
        </div>`;
      }).join('')
    : (app.tabs.length ? '<div class="side-empty">最近没有其他文书</div>' : '');

  const filesPanel = `
    <div class="side-section">
      <div class="side-head"><span>已打开</span><span class="side-count">${app.tabs.length}</span></div>
      <div class="side-list">${openedHtml}</div>
    </div>
    <div class="side-section side-recents-section">
      <div class="side-head"><span>最近</span>${recents.length ? '<button class="side-link" type="button" data-action="recents.clear" title="清空最近列表">清空</button>' : ''}</div>
      <div class="side-list">${recentsHtml}</div>
    </div>`;

  const outlineHtml = app.outline.length
    ? app.outline.map((o) => `<button class="outline-item" type="button" data-action="outline.jump" data-line="${o.line}" style="--lvl:${Math.max(0, o.level - 1)}" title="${esc(o.text)}">
        <span class="outline-mark"></span><span class="outline-text">${esc(o.text)}</span>
      </button>`).join('')
    : `<div class="side-empty side-outline-empty">${icon('list', 20)}<span>${outlineHint(app)}</span></div>`;

  const outlinePanel = `
    <div class="side-section outline-section">
      <div class="side-head"><span>本文大纲</span><span class="side-count">${app.outline.length}</span></div>
      <div class="outline-list">${outlineHtml}</div>
    </div>`;

  return `<aside class="sidebar" id="sidebar" aria-label="侧栏">
    <div class="side-tabs" role="tablist">
      <span class="side-slider" style="transform:translateX(${isFiles ? '0%' : '100%'})"></span>
      <button class="side-tab${isFiles ? ' is-active' : ''}" type="button" role="tab" aria-selected="${isFiles}" data-action="sidebar.tab" data-tab="files">${icon('bookOpen', 15)}<span>文书</span></button>
      <button class="side-tab${!isFiles ? ' is-active' : ''}" type="button" role="tab" aria-selected="${!isFiles}" data-action="sidebar.tab" data-tab="outline">${icon('list', 15)}<span>大纲</span></button>
    </div>
    <div class="side-body">${isFiles ? filesPanel : outlinePanel}</div>
    ${renderWritingCard(app)}
  </aside>`;
}

function outlineHint(app: App): string {
  const tab = app.activeTab;
  if (!tab) return '打开一份文稿后，这里会列出它的章节与标题。';
  if (tab.mode === 'huge') return '极速模式暂不生成大纲；载入完整编辑后可用。';
  if (tab.language === 'markdown') return '这份 Markdown 还没有标题。用 # 或 ## 写下小标题，就会出现在这里。';
  if (tab.language === 'plaintext') return '在 TXT 中写下「第X章」「楔子」「尾声」等行，会自动成为大纲。';
  return '当前格式不支持大纲；支持 Markdown 与 TXT 章节。';
}

export function renderWritingCard(app: App): string {
  const today = app.getTodayWords();
  const goal = Math.max(200, app.settings.dailyGoal || 2000);
  const pct = Math.max(0, Math.min(100, Math.round((today / goal) * 100)));
  const deg = (pct / 100) * 360;
  return `<div class="writing-card">
    <div class="writing-ring" style="--p:${deg}deg" role="img" aria-label="今日笔耕 ${pct}%">
      <div class="writing-ring-inner"><span>${pct}</span><small>%</small></div>
    </div>
    <div class="writing-main">
      <div class="writing-title">今日笔耕</div>
      <div class="writing-num"><b>${fmtCount(today)}</b><span> / ${fmtCount(goal)} 字</span></div>
      <div class="writing-sub">${icon('clock', 12)}<span>本次专注</span><span id="focus-timer">${fmtDuration(app.getFocusElapsedMs())}</span></div>
    </div>
  </div>`;
}