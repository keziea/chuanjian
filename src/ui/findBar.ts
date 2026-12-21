import type { App } from '../app';
import { esc } from './dom';
import { icon } from './icons';

function countText(app: App): string {
  const f = app.find;
  if (!f.query) return '0/0';
  if (f.searching) return '查找中…';
  if (f.error) return '0/0';
  if (f.totalFound <= 0) return '0/0';
  const cur = f.current >= 0 ? f.current + 1 : 0;
  let total = f.totalFound > 99999 ? '99999+' : String(f.totalFound);
  if (f.truncated && f.totalFound <= 99999) total += '+';
  return `${cur}/${total}`;
}

export function renderFindBar(app: App): string {
  const f = app.find;
  const isHuge = app.activeTab?.mode === 'huge';
  const msg = f.error || f.progressText || '';
  const replaceRow = f.replaceOpen
    ? `<div class="fb-row fb-replace-row">
        <div class="fb-input-wrap">
          <span class="fb-lead-ico">${icon('replace', 14)}</span>
          <input id="replace-input" class="fb-input" data-find="replacement" type="text" placeholder="替换为…" value="${esc(f.replacement)}" spellcheck="false" autocomplete="off" aria-label="替换内容" />
        </div>
        <button class="btn btn-soft fb-act" type="button" data-action="find.replaceOne"${isHuge ? ' disabled' : ''} title="${isHuge ? '极速模式只读' : '替换当前命中'}">替换</button>
        <button class="btn btn-soft fb-act" type="button" data-action="find.replaceAll"${isHuge ? ' disabled' : ''} title="${isHuge ? '极速模式只读' : '替换全部匹配（单步撤销）'}">全部替换</button>
      </div>`
    : '';
  return `<div class="findbar${f.replaceOpen ? ' is-replace' : ''}" id="findbar" role="search" aria-label="查找与替换">
    <div class="fb-row">
      <div class="fb-input-wrap${f.error ? ' has-error' : ''}">
        ${icon('search', 15)}
        <input id="find-input" class="fb-input" data-find="query" type="text" placeholder="查找…" value="${esc(f.query)}" spellcheck="false" autocomplete="off" aria-label="查找内容" />
        <span class="fb-count" id="find-count">${esc(countText(app))}</span>
      </div>
      <button class="fb-opt${f.options.caseSensitive ? ' is-on' : ''}" type="button" data-action="find.toggleCase" title="区分大小写" aria-label="区分大小写" aria-pressed="${f.options.caseSensitive}">Aa</button>
      <button class="fb-opt fb-opt-word${f.options.wholeWord ? ' is-on' : ''}" type="button" data-action="find.toggleWord" title="全词匹配" aria-label="全词匹配" aria-pressed="${f.options.wholeWord}"><u>ab</u></button>
      <button class="fb-opt fb-opt-regex${f.options.regex ? ' is-on' : ''}" type="button" data-action="find.toggleRegex" title="正则表达式" aria-label="正则表达式" aria-pressed="${f.options.regex}">.*</button>
      <span class="fb-sep"></span>
      <button class="fb-btn" type="button" data-action="find.prev" title="上一个 (Shift+Enter / Shift+F3)" aria-label="上一个命中">${icon('arrowUp', 16)}</button>
      <button class="fb-btn" type="button" data-action="find.next" title="下一个 (Enter / F3)" aria-label="下一个命中">${icon('arrowDown', 16)}</button>
      <button class="fb-btn${f.replaceOpen ? ' is-on' : ''}" type="button" data-action="find.toggleReplace" title="${f.replaceOpen ? '收起替换' : '展开替换'}" aria-label="切换替换" aria-pressed="${f.replaceOpen}">${icon('replace', 16)}</button>
      <button class="fb-btn fb-close" type="button" data-action="find.close" title="关闭 (Esc)" aria-label="关闭查找">${icon('x', 16)}</button>
    </div>
    <div class="fb-msg-row${msg ? ' has-msg' : ''}" id="find-msg-row">
      <span class="fb-error" id="find-error">${esc(f.error || '')}</span>
      <span class="fb-progress" id="find-progress">${esc(f.progressText || '')}</span>
    </div>
    ${replaceRow}
  </div>`;
}

/** 只更新查找条中的计数/选项/提示，不重建输入框，保证输入焦点与候选词稳定。 */
export function updateFindBar(app: App): void {
  const bar = document.getElementById('findbar');
  if (!bar) return;
  const f = app.find;
  const count = bar.querySelector('#find-count') as HTMLElement | null;
  if (count) count.textContent = countText(app);
  const wrap = bar.querySelector('.fb-input-wrap') as HTMLElement | null;
  if (wrap) wrap.classList.toggle('has-error', !!f.error);
  const err = bar.querySelector('#find-error') as HTMLElement | null;
  if (err) err.textContent = f.error || '';
  const prog = bar.querySelector('#find-progress') as HTMLElement | null;
  if (prog) prog.textContent = f.progressText || '';
  const msgRow = bar.querySelector('#find-msg-row') as HTMLElement | null;
  if (msgRow) msgRow.classList.toggle('has-msg', !!(f.error || f.progressText));
  const setOpt = (action: string, on: boolean) => {
    const b = bar.querySelector(`[data-action="${action}"]`) as HTMLElement | null;
    if (!b) return;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  };
  setOpt('find.toggleCase', f.options.caseSensitive);
  setOpt('find.toggleWord', f.options.wholeWord);
  setOpt('find.toggleRegex', f.options.regex);
  const rep = bar.querySelector('[data-action="find.toggleReplace"]') as HTMLElement | null;
  if (rep) {
    rep.classList.toggle('is-on', f.replaceOpen);
    rep.setAttribute('aria-pressed', String(f.replaceOpen));
  }
  const isHuge = app.activeTab?.mode === 'huge';
  (['find.replaceOne', 'find.replaceAll'] as const).forEach((a) => {
    const b = bar.querySelector(`[data-action="${a}"]`) as HTMLButtonElement | null;
    if (b) b.disabled = isHuge;
  });
}