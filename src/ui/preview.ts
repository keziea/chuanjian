import type { App } from '../app';
import type { PreviewResult } from '../core/previewers';
import { esc, fmtClock, clamp } from './dom';
import { icon } from './icons';

/** 把 core/previewers.ts 的结果转成预览面板 HTML。 */
export function renderPreviewResult(result: PreviewResult): string {
  switch (result.kind) {
    case 'html':
      return `<div class="preview-html">${result.html}</div>${result.note ? `<div class="preview-note">${esc(result.note)}</div>` : ''}`;
    case 'iframe':
      return `<div class="preview-iframe-wrap"><iframe class="preview-iframe" sandbox="" srcdoc="${esc(result.html)}" title="HTML 预览（脚本已禁用）"></iframe></div>${result.note ? `<div class="preview-note">${esc(result.note)}</div>` : ''}`;
    case 'json':
      return `${result.note ? `<div class="preview-note">${esc(result.note)}</div>` : ''}<pre class="preview-json"><code>${result.html}</code></pre>`;
    case 'table': {
      const head = result.headers.map((h) => `<th>${esc(h)}</th>`).join('');
      const rows = result.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
      return `${result.note ? `<div class="preview-note">${esc(result.note)}</div>` : ''}<div class="preview-table-wrap"><table class="preview-table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    case 'message':
      return `<div class="preview-card"><span class="preview-card-ico">${icon('eye', 24)}</span><b>暂不渲染预览</b><p>${esc(result.message)}</p></div>`;
    case 'error':
      return `<div class="preview-card preview-card-error"><span class="preview-card-ico">${icon('alert', 24)}</span><b>预览生成失败</b><p>${esc(result.message)}</p></div>`;
    default:
      return '';
  }
}

export interface PreviewCache {
  label: string;
  result: PreviewResult;
  updatedAt: number;
}

export function renderPreviewPane(app: App): string {
  const tab = app.activeTab;
  if (!tab || !tab.previewOpen) return '';
  const pc: PreviewCache | null = app.previewCache;
  const body = pc
    ? renderPreviewResult(pc.result)
    : `<div class="preview-card"><span class="preview-card-ico">${icon('eye', 24)}</span><b>正在整理预览…</b><p>第一次预览需要一小会儿。</p></div>`;
  return `<aside class="preview-pane" id="preview-pane" aria-label="预览面板">
    <div class="preview-head">
      <div class="preview-title">${icon('eye', 15)}<span>预览 · ${esc(pc?.label || '')}</span></div>
      <div class="preview-head-right">
        <span class="preview-time" id="preview-time">${pc?.updatedAt ? `更新于 ${esc(fmtClock(pc.updatedAt))}` : ''}</span>
        <button class="icon-mini" type="button" data-action="preview.close" title="关闭预览 (Ctrl+E)" aria-label="关闭预览">${icon('x', 14)}</button>
      </div>
    </div>
    <div class="preview-body" id="preview-body">${body}</div>
  </aside>`;
}

/** 预览内容局部刷新（不重建面板头部、不重置滚动位置）。 */
export function updatePreviewBody(app: App): void {
  const body = document.getElementById('preview-body');
  const pc: PreviewCache | null = app.previewCache;
  if (!body || !pc) return;
  body.innerHTML = renderPreviewResult(pc.result);
  const time = document.getElementById('preview-time');
  if (time) time.textContent = `更新于 ${fmtClock(pc.updatedAt)}`;
}

/** 拖动分隔条调整预览宽度，双击恢复默认 44%。 */
export function bindPreviewResizer(app: App): void {
  const handle = document.getElementById('preview-resizer');
  if (!handle) return;
  let dragging = false;
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    const stage = document.getElementById('editor-stage');
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = clamp((rect.right - e.clientX) / rect.width, 0.28, 0.72);
    app.setPreviewRatio(ratio);
  };
  const onUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    try { (handle as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    document.body.classList.remove('is-col-resizing');
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (!app.activeTab?.previewOpen) return;
    dragging = true;
    e.preventDefault();
    try { (handle as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
    document.body.classList.add('is-col-resizing');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
  handle.addEventListener('dblclick', () => {
    if (app.activeTab?.previewOpen) app.setPreviewRatio(0.44);
  });
}