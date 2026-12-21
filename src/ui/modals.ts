import type { App } from '../app';
import { esc, fmtDuration } from './dom';
import { icon, brandMark } from './icons';
import { THEMES } from '../core/themes';
import { ENCODING_LIST, ENCODING_NAMES } from '../core/languages';
import { SHORTCUT_SECTIONS } from '../core/shortcuts';
import { APP_NAME, APP_SLOGAN, APP_VERSION } from '../core/constants';

export interface ConfirmButton {
  label: string;
  kind?: 'primary' | 'danger' | 'ghost';
  value?: string;
  onClick?: () => void;
}

export interface ConfirmState {
  title: string;
  message: string;
  detail?: string;
  tag?: string;
  buttons: ConfirmButton[];
}

export function renderModal(app: App): string {
  const m = app.modal;
  if (!m) return '';
  if (m.type === 'settings') return renderSettingsModal(app);
  if (m.type === 'shortcuts') return renderShortcutsModal();
  if (m.type === 'about') return renderAboutModal(app);
  if (m.type === 'confirm') return renderConfirmModal(m.confirm);
  return '';
}

// ---------------- 设置 ----------------

const SETTINGS_SECTIONS: Array<{ id: string; label: string; icon: string }> = [
  { id: 'appearance', label: '外观', icon: 'palette' },
  { id: 'editor', label: '编辑', icon: 'pen' },
  { id: 'writing', label: '写作', icon: 'feather' },
  { id: 'about', label: '关于', icon: 'info' },
];

function renderSettingsModal(app: App): string {
  const sec = app.settingsSection || 'appearance';
  const nav = SETTINGS_SECTIONS.map((s) => `<button class="set-nav-item${sec === s.id ? ' is-active' : ''}" type="button" data-action="settings.section" data-section="${s.id}">
      ${icon(s.icon, 16)}<span>${s.label}</span>
    </button>`).join('');
  return `<div class="modal-backdrop" id="modal-backdrop">
    <div class="modal settings-modal" id="settings-modal" role="dialog" aria-modal="true" aria-label="设置">
      <div class="modal-head">
        <div class="modal-title">${icon('settings', 18)}<span>设置</span></div>
        <button class="icon-btn" type="button" data-action="modal.close" aria-label="关闭设置" title="关闭 (Esc)">${icon('x', 17)}</button>
      </div>
      <div class="settings-body">
        <nav class="settings-nav" aria-label="设置分类">${nav}</nav>
        <div class="settings-panel" id="settings-panel">${renderSettingsSection(app, sec)}</div>
      </div>
      <div class="modal-foot">
        <span class="modal-foot-hint">改动即时生效，并自动保存到本机。</span>
        <button class="btn btn-primary" type="button" data-action="modal.close">完成</button>
      </div>
    </div>
  </div>`;
}

function sliderRow(app: App, key: string, label: string, desc: string, min: number, max: number, step: number, value: number, display: string): string {
  return `<div class="set-row">
    <div class="set-label"><b>${esc(label)}</b><span>${esc(desc)}</span></div>
    <div class="set-control set-slider">
      <input type="range" data-setting="${esc(key)}" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${esc(label)}" />
      <span class="set-val" id="set-val-${esc(key)}">${esc(display)}</span>
    </div>
  </div>`;
}

function toggleRow(app: App, key: string, label: string, desc: string): string {
  const on = !!(app.settings as any)[key];
  return `<div class="set-row">
    <div class="set-label"><b>${esc(label)}</b><span>${esc(desc)}</span></div>
    <div class="set-control">
      <button class="toggle${on ? ' is-on' : ''}" type="button" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-action="settings.toggle" data-key="${esc(key)}"><span class="toggle-knob"></span></button>
    </div>
  </div>`;
}

function renderSettingsSection(app: App, sec: string): string {
  const s = app.settings;
  if (sec === 'appearance') {
    return `<div class="set-section-title">外观</div>
      <div class="set-block">
        <div class="set-block-title">纸面主题</div>
        <div class="theme-choices" role="radiogroup" aria-label="主题">
          ${THEMES.map((t) => {
            const on = s.theme === t.id;
            return `<button class="theme-choice${on ? ' is-active' : ''}" type="button" role="radio" aria-checked="${on}" data-action="settings.theme" data-id="${t.id}">
              <span class="tc-swatch" style="background:${t.paper}">
                <i style="background:${t.ink}"></i><i style="background:${t.ink};opacity:.55"></i><i style="background:${t.ink};opacity:.3"></i>
                <b style="background:${t.accent}"></b>
              </span>
              <span class="tc-name">${esc(t.name)}</span>
              <span class="tc-tag">${esc(t.tagline)}</span>
              ${on ? `<span class="tc-check">${icon('check', 12)}</span>` : ''}
            </button>`;
          }).join('')}
        </div>
      </div>
      <div class="set-block">
        <div class="set-block-title">编辑字体</div>
        <div class="seg-row" role="radiogroup" aria-label="编辑字体">
          ${(['serif', 'sans', 'mono'] as const).map((id) => {
            const names: Record<string, { name: string; sample: string }> = { serif: { name: '宋体笺', sample: '宋体 · 最有稿纸气' }, sans: { name: '黑体笺', sample: '黑体 · 清晰利落' }, mono: { name: '等宽笺', sample: '等宽 · 代码友好' } };
            const on = s.fontFamily === id;
            return `<button class="seg-choice${on ? ' is-active' : ''}" type="button" role="radio" aria-checked="${on}" data-action="settings.choose" data-key="fontFamily" data-value="${id}">
              <span class="seg-choice-name">${names[id].name}</span><span class="seg-choice-sub">${names[id].sample}</span>
            </button>`;
          }).join('')}
        </div>
      </div>
      ${sliderRow(app, 'fontSize', '字号', '13 – 28 px，默认 17', 13, 28, 1, s.fontSize, `${s.fontSize} px`)}
      ${sliderRow(app, 'lineHeight', '行高', '1.4 – 2.2 倍，宽松更护眼', 1.4, 2.2, 0.05, s.lineHeight, `${Number(s.lineHeight).toFixed(2)}`)}
      ${sliderRow(app, 'letterSpacing', '字距', '0 – 0.05 em，微调呼吸感', 0, 0.05, 0.005, s.letterSpacing, `${Number(s.letterSpacing).toFixed(3)} em`)}
      <div class="set-row">
        <div class="set-label"><b>纸面宽度</b><span>宽屏时正文的最大阅读宽度</span></div>
        <div class="set-control">
          <div class="seg-mini" role="radiogroup" aria-label="纸面宽度">
            ${([['wide', '宽'], ['medium', '中'], ['narrow', '窄']] as const).map(([v, n]) => `<button class="seg-mini-item${s.paperWidth === v ? ' is-active' : ''}" type="button" role="radio" aria-checked="${s.paperWidth === v}" data-action="settings.choose" data-key="paperWidth" data-value="${v}">${n}</button>`).join('')}
          </div>
        </div>
      </div>
      ${toggleRow(app, 'showLineNumbers', '显示行号', '在纸面左侧显示行号槽')}
      <div class="set-tip">${icon('info', 14)}<span>主题切换只过渡颜色，不在编辑时触发动画；所有主题均为本地配色，不联网取色。</span></div>`;
  }
  if (sec === 'editor') {
    return `<div class="set-section-title">编辑</div>
      <div class="set-row">
        <div class="set-label"><b>缩进宽度</b><span>Tab 与自动缩进使用的空格数</span></div>
        <div class="set-control">
          <div class="seg-mini" role="radiogroup" aria-label="缩进宽度">
            ${[2, 4, 8].map((n) => `<button class="seg-mini-item${s.tabSize === n ? ' is-active' : ''}" type="button" role="radio" aria-checked="${s.tabSize === n}" data-action="settings.choose" data-key="tabSize" data-value="${n}">${n} 格</button>`).join('')}
          </div>
        </div>
      </div>
      ${toggleRow(app, 'wrapByDefault', '默认自动换行', '新打开的文本文书自动折行；关闭后可用 Shift+滚轮 水平查看')}
      ${toggleRow(app, 'typewriter', '打字机滚动', '光标移动时尽量保持所在行位于视口中央')}
      ${toggleRow(app, 'autoSaveDraft', '自动保存草稿', '每 4 秒把未保存的内容写入本机草稿目录，意外关闭后可恢复')}
      <div class="set-block set-about-block">
        <div class="set-block-title">大文件保护阈值</div>
        <div class="set-kv"><span>极速只读模式</span><b>大于 48 MB</b></div>
        <div class="set-kv"><span>可载入完整编辑上限</span><b>128 MB</b></div>
        <div class="set-kv"><span>自动换行阈值</span><b>30 万行 / 1200 万字符</b></div>
        <div class="set-kv"><span>单行显示上限</span><b>16,384 字符</b></div>
      </div>
      <div class="set-tip">${icon('info', 14)}<span>超过阈值的文件会以「极速模式 · 只读」打开：首屏立即可见、索引在后台建立、滚动按行读取磁盘块，全文不进入内存，因此不会卡顿。</span></div>`;
  }
  if (sec === 'writing') {
    const goal = s.dailyGoal || 2000;
    const today = app.getTodayWords();
    const pct = Math.min(100, Math.round((today / Math.max(200, goal)) * 100));
    return `<div class="set-section-title">写作</div>
      <div class="set-row">
        <div class="set-label"><b>每日目标</b><span>200 – 20,000 字，与「今日笔耕」圆环联动</span></div>
        <div class="set-control set-slider">
          <input type="number" class="num-input" data-setting="dailyGoal" min="200" max="20000" step="100" value="${goal}" aria-label="每日目标字数" />
          <span class="set-val">字 / 天</span>
        </div>
      </div>
      <div class="set-block">
        <div class="set-block-title">今日进度</div>
        <div class="writing-summary">
          <div class="ws-num"><b>${today.toLocaleString('en-US')}</b><span>/ ${goal.toLocaleString('en-US')} 字</span></div>
          <div class="ws-bar"><span style="width:${pct}%"></span></div>
          <div class="ws-sub">已完成 ${pct}%${today >= goal ? ' · 今日目标达成，辛苦了。' : ''}</div>
        </div>
      </div>
      <div class="set-block">
        <div class="set-block-title">本次专注</div>
        <div class="set-kv"><span>已专注</span><b>${fmtDuration(app.getFocusElapsedMs())}</b></div>
        <div class="set-kv"><span>专注模式快捷键</span><b>Ctrl + Shift + F</b></div>
      </div>
      ${toggleRow(app, 'autoSaveDraft', '自动保存草稿', '每 4 秒写入本机；保存正式文件后自动清除草稿标记')}
      <div class="set-tip">${icon('feather', 14)}<span>今日笔耕按本地日期跨日归零；字数由全文中文、英文与数字综合统计，只保存在本机。</span></div>`;
  }
  return `<div class="set-section-title">关于</div>
    <div class="about-panel">
      <div class="about-brand-lg">${brandMark(64)}</div>
      <div class="about-name">${APP_NAME}<span>v${APP_VERSION}</span></div>
      <div class="about-slogan">${APP_SLOGAN}</div>
      <p class="about-desc">川笺是一张护眼、安静、对超大文本毫无畏惧的本地文字工作台。支持 TXT、Markdown、JSON、HTML、CSV 等多种文本格式，编辑与预览并排，所有文字只留在你的电脑里。</p>
      <div class="about-actions">
        <button class="btn btn-soft" type="button" data-action="ui.shortcuts">${icon('keyboard', 15)}<span>键盘快捷键</span></button>
        <button class="btn btn-soft" type="button" data-action="ui.about">${icon('info', 15)}<span>关于川笺</span></button>
      </div>
    </div>`;
}

// ---------------- 快捷键 ----------------

function renderShortcutsModal(): string {
  const cols = `
    <div class="sc-col">${SHORTCUT_SECTIONS.slice(0, 3).map((sec) => `<section class="sc-section"><h4>${esc(sec.title)}</h4>${sec.rows.map((r) => `<div class="sc-row"><span class="sc-label">${esc(r.label)}</span><span class="sc-keys">${r.keys.split(' / ').map((k) => `<kbd>${esc(k)}</kbd>`).join('<span class="sc-or">/</span>')}</span></div>`).join('')}</section>`).join('')}</div>
    <div class="sc-col">${SHORTCUT_SECTIONS.slice(3).map((sec) => `<section class="sc-section"><h4>${esc(sec.title)}</h4>${sec.rows.map((r) => `<div class="sc-row"><span class="sc-label">${esc(r.label)}</span><span class="sc-keys">${r.keys.split(' / ').map((k) => `<kbd>${esc(k)}</kbd>`).join('<span class="sc-or">/</span>')}</span></div>`).join('')}</section>`).join('')}</div>`;
  return `<div class="modal-backdrop" id="modal-backdrop">
    <div class="modal shortcuts-modal" role="dialog" aria-modal="true" aria-label="键盘快捷键">
      <div class="modal-head">
        <div class="modal-title">${icon('keyboard', 18)}<span>键盘快捷键</span></div>
        <button class="icon-btn" type="button" data-action="modal.close" aria-label="关闭快捷键" title="关闭 (Esc)">${icon('x', 17)}</button>
      </div>
      <div class="sc-body">${cols}</div>
      <div class="modal-foot"><span class="modal-foot-hint">镜头里的世界就这一张纸：把常用操作练成肌肉记忆，写作就不会被打断。</span><button class="btn btn-primary" type="button" data-action="modal.close">知道了</button></div>
    </div>
  </div>`;
}

// ---------------- 关于 ----------------

function renderAboutModal(app: App): string {
  return `<div class="modal-backdrop" id="modal-backdrop">
    <div class="modal about-modal" role="dialog" aria-modal="true" aria-label="关于川笺">
      <button class="icon-btn about-close" type="button" data-action="modal.close" aria-label="关闭关于" title="关闭 (Esc)">${icon('x', 17)}</button>
      <div class="about-hero">
        <div class="about-brand-xl">${brandMark(72)}</div>
        <div class="about-name">${APP_NAME}<span>v${APP_VERSION}</span></div>
        <div class="about-slogan">${APP_SLOGAN}</div>
        <p class="about-desc">一张护眼、安静、对超大文本毫无畏惧的本地文字工作台。</p>
      </div>
      <div class="about-features">
        <div class="af-item"><span class="af-ico">${icon('zap', 18)}</span><b>秒开大文件</b><span>48 MB 以上自动进入极速只读：首屏不等索引、视口按需读盘、后台稀疏行索引。</span></div>
        <div class="af-item"><span class="af-ico">${icon('palette', 18)}</span><b>六套主题</b><span>暖笺、宣纸、雾青、樱霞、松墨、夜航；默认暖笺纸色，长时间阅读更护眼。</span></div>
        <div class="af-item"><span class="af-ico">${icon('layers', 18)}</span><b>多种文本格式</b><span>以 TXT 为主，兼顾 Markdown、JSON、HTML、CSV、日志与常见代码文本。</span></div>
        <div class="af-item"><span class="af-ico">${icon('shield', 18)}</span><b>完全本地</b><span>不联网、不登录、不上传。草稿、设置、统计都只写在本机用户目录。</span></div>
      </div>
      <div class="about-foot">
        <span class="about-copy">© 2026 川笺 · 本地优先的纯文本工作台</span>
        <button class="btn btn-primary" type="button" data-action="modal.close">回到纸面</button>
      </div>
    </div>
  </div>`;
}

// ---------------- 确认 ----------------

function renderConfirmModal(c: ConfirmState): string {
  const btns = c.buttons.map((b, i) => `<button class="btn ${b.kind === 'primary' ? 'btn-primary' : b.kind === 'danger' ? 'btn-danger' : 'btn-ghost'}" type="button" data-action="confirm.choose" data-idx="${i}">${esc(b.label)}</button>`).join('');
  return `<div class="modal-backdrop" id="modal-backdrop">
    <div class="modal confirm-modal" role="alertdialog" aria-modal="true" aria-label="${esc(c.title)}">
      <div class="confirm-body">
        <div class="confirm-ico">${icon('alert', 22)}</div>
        <div class="confirm-main">
          <div class="confirm-title">${esc(c.title)}</div>
          <div class="confirm-msg">${esc(c.message)}</div>
          ${c.detail ? `<div class="confirm-detail">${esc(c.detail)}</div>` : ''}
        </div>
      </div>
      <div class="confirm-actions">${btns}</div>
    </div>
  </div>`;
}

// ---------------- 跳转到行 ----------------

export function renderGotoLine(app: App): string {
  if (!app.gotoState) return '';
  const g = app.gotoState;
  return `<div class="modal-backdrop goto-backdrop" id="goto-backdrop">
    <div class="goto-pop" role="dialog" aria-modal="true" aria-label="跳转到行">
      <div class="goto-head">${icon('listOrdered', 16)}<span>跳转到行</span><span class="goto-range">${esc(g.rangeText)}</span></div>
      <div class="goto-input-row">
        <input id="goto-input" type="text" inputmode="numeric" autocomplete="off" value="${esc(g.value)}" placeholder="输入行号，例如 120" aria-label="行号" />
        <button class="btn btn-primary btn-sm" type="button" data-action="goto.confirm"${g.canConfirm ? '' : ' disabled'}>跳转</button>
      </div>
      <div class="goto-msg${g.error ? ' is-error' : ''}">${esc(g.error || g.hint || '')}</div>
    </div>
  </div>`;
}