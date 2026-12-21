import { esc } from './dom';
import { icon } from './icons';

let root: HTMLElement | null = null;

function ensureRoot(): HTMLElement {
  if (root && root.isConnected) return root;
  root = document.getElementById('toast-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'toast-root';
    root.className = 'toast-root';
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', 'polite');
    document.body.appendChild(root);
  }
  return root;
}

export function showToast(message: string, kind: 'info' | 'ok' | 'error' = 'info', ms?: number): void {
  const host = ensureRoot();
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  const ico = kind === 'error' ? 'alert' : kind === 'ok' ? 'check' : 'info';
  el.innerHTML = `<span class="toast-ico">${icon(ico, 15)}</span><span class="toast-msg">${esc(message)}</span>`;
  host.appendChild(el);
  // 最多同时显示 4 条
  while (host.children.length > 4) host.removeChild(host.firstElementChild as Element);
  const life = ms != null ? ms : kind === 'error' ? 4500 : 2600;
  requestAnimationFrame(() => el.classList.add('is-in'));
  window.setTimeout(() => {
    el.classList.remove('is-in');
    el.classList.add('is-out');
    window.setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 200);
  }, life);
}

export function toast(message: string, kind: 'info' | 'ok' | 'error' = 'info', ms?: number): void {
  showToast(message, kind, ms);
}