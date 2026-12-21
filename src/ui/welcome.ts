import type { App } from '../app';
import { esc, shortPath, dirOf, fmtRelative } from './dom';
import { icon, brandMark } from './icons';
import { getLang } from '../core/languages';
import { formatSize } from '../core/tab';

export function renderWelcome(app: App): string {
  const recents = app.recents.slice(0, 6);
  const recentHtml = recents.length
    ? `<div class="welcome-section-head"><span>最近文书</span><button class="link-btn" type="button" data-action="ui.quickOpen">查看全部</button></div>
       <div class="welcome-recents">
         ${recents.map((r) => {
           const lang = getLang(app.languageForPath(r.path));
           return `<button class="recent-card" type="button" data-action="recent.open" data-path="${esc(r.path)}" title="${esc(r.path)}">
             <span class="recent-dot" style="background:${lang.color}"></span>
             <span class="recent-name">${esc(r.name)}</span>
             <span class="recent-meta"><span>${esc(formatSize(r.size))}</span><span class="recent-sep">·</span><span>${esc(fmtRelative(r.openedAt || r.mtimeMs))}</span></span>
             <span class="recent-dir">${esc(shortPath(dirOf(r.path), 34))}</span>
           </button>`;
         }).join('')}
       </div>`
    : `<div class="welcome-highlights">
         <div class="highlight"><span class="highlight-ico">${icon('zap', 20)}</span><b>再大的文本，一点就开</b><span>超过 48 MB 自动进入极速只读模式，首屏不等索引，滚动不卡顿。</span></div>
         <div class="highlight"><span class="highlight-ico">${icon('palette', 20)}</span><b>六套护眼主题</b><span>暖笺为默认纸色，另有宣纸、雾青、樱霞与两套夜色，任你挑选。</span></div>
         <div class="highlight"><span class="highlight-ico">${icon('shield', 20)}</span><b>完全本地</b><span>不联网、不登录、不上传。文字只留在你的电脑里。</span></div>
       </div>`;

  return `<div class="welcome" id="welcome">
    <div class="welcome-hero">
      <div class="welcome-mark">${brandMark(78)}</div>
      <h1 class="welcome-title">川笺</h1>
      <p class="welcome-slogan">万卷如川，落笔从容</p>
      <p class="welcome-lead">一张护眼、安静、对超大文本毫无畏惧的本地文字工作台。</p>
      <div class="welcome-actions">
        <button class="btn btn-primary btn-lg" type="button" data-action="file.new">${icon('plus', 17)}<span>新建文档</span></button>
        <button class="btn btn-paper btn-lg" type="button" data-action="file.open">${icon('folderOpen', 17)}<span>打开文件</span></button>
      </div>
      <div class="welcome-hint"><kbd>Ctrl</kbd><span>+</span><kbd>O</kbd><span>打开</span><i>·</i><kbd>Ctrl</kbd><span>+</span><kbd>N</kbd><span>新建</span><i>·</i><span>拖放文件到此窗口</span></div>
    </div>
    <div class="welcome-body">${recentHtml}</div>
    <div class="welcome-badges">
      <span class="badge">${icon('zap', 13)}秒开大文件</span>
      <span class="badge">${icon('palette', 13)}六套主题</span>
      <span class="badge">${icon('shield', 13)}完全本地</span>
      <span class="badge badge-ghost">v${esc(app.version)}</span>
    </div>
  </div>`;
}