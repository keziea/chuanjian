import './styles/themes.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/editor.css';
import './styles/preview.css';

import { App } from './app';

async function boot(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) {
    console.error('[川笺] 找不到 #app 挂载点');
    return;
  }
  try {
    const app = new App(root);
    await app.init();
  } catch (err) {
    console.error('[川笺] 启动失败：', err);
    root.innerHTML = `<div style="padding:48px;font-family:system-ui,sans-serif;color:#7a1f1f">
      <h2 style="margin:0 0 12px">川笺启动失败</h2>
      <p style="margin:0;color:#555">请查看主进程日志 logs/main-error.log 或重新安装软件。</p>
      <pre style="margin-top:16px;white-space:pre-wrap;color:#999">${String((err as Error)?.stack || err).replace(/</g, '&lt;')}</pre>
    </div>`;
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { void boot(); });
} else {
  void boot();
}