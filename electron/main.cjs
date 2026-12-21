'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

// 测试/便携隔离用户数据目录：必须在 requestSingleInstanceLock 与 ready 之前设置
if (process.env.CJ_USER_DATA) {
  try {
    app.setPath('userData', process.env.CJ_USER_DATA);
  } catch (err) {
    console.error('设置 CJ_USER_DATA 失败', err);
  }
}

const { Store } = require('./services/store.cjs');
const { registerIpc } = require('./ipc.cjs');

const isDev = process.argv.includes('--dev') || process.env.CJ_DEV === '1';
const isE2E = process.env.CJ_E2E === '1' || process.argv.includes('--cj-e2e');
const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.setAppUserModelId('com.chuanjian.editor');

  let mainWindow = null;
  let store = null;
  let ipcCtx = null;
  let pollTimer = null;
  let allowClose = false; // main.cjs 层：渲染端已确认可以关闭
  let boundsTimer = null;
  const launchPathsRef = { value: extractFileArgs(process.argv) };

  function extractFileArgs(argv) {
    const args = Array.isArray(argv) ? argv.slice(1) : [];
    const out = [];
    for (const a of args) {
      if (!a || a.startsWith('-') || a === '.') continue;
      try {
        const resolved = path.resolve(a);
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) out.push(resolved);
      } catch {
        // 忽略无法解析的参数
      }
    }
    return [...new Set(out)];
  }

  function logMainError(err) {
    try {
      if (!store) return;
      const line = `[${new Date().toISOString()}] ${err && err.stack ? err.stack : String(err)}\n`;
      fs.appendFileSync(path.join(store.logsDir, 'main-error.log'), line, 'utf8');
    } catch {
      // 忽略日志写入失败
    }
  }

  function saveBoundsSoon() {
    if (!mainWindow || mainWindow.isDestroyed() || !store) return;
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const maximized = mainWindow.isMaximized();
      const b = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
      store.saveWindowState({ ...b, maximized });
    }, 350);
  }

  function createWindow() {
    const state = store.getWindowState();
    const iconPath = path.join(__dirname, '..', 'build', 'icon.ico');
    const win = new BrowserWindow({
      width: state.width,
      height: state.height,
      x: state.x != null ? state.x : undefined,
      y: state.y != null ? state.y : undefined,
      minWidth: 1024,
      minHeight: 660,
      frame: false,
      show: false,
      backgroundColor: '#EFE7DA',
      title: '川笺',
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
        backgroundThrottling: false,
        additionalArguments: isE2E ? ['--cj-e2e'] : [],
      },
    });
    mainWindow = win;

    win.once('ready-to-show', () => {
      if (state.maximized) win.maximize();
      win.show();
    });

    win.on('maximize', () => {
      if (ipcCtx) ipcCtx.send('evt:maximizeChanged', true);
      saveBoundsSoon();
    });
    win.on('unmaximize', () => {
      if (ipcCtx) ipcCtx.send('evt:maximizeChanged', false);
      saveBoundsSoon();
    });
    win.on('resize', saveBoundsSoon);
    win.on('move', saveBoundsSoon);

    win.on('close', (event) => {
      if (allowClose || app.__cjAllowClose) {
        if (store && !win.isDestroyed()) {
          const maximized = win.isMaximized();
          const b = maximized ? win.getNormalBounds() : win.getBounds();
          store.saveWindowState({ ...b, maximized });
        }
        return;
      }
      event.preventDefault();
      if (ipcCtx) ipcCtx.send('evt:beforeClose', null);
    });

    win.on('closed', () => {
      mainWindow = null;
    });

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event, url) => {
      const current = win.webContents.getURL();
      if (url !== current) event.preventDefault();
    });
    win.webContents.on('render-process-gone', (_e, details) => {
      logMainError(new Error('渲染进程退出：' + JSON.stringify(details)));
    });

    if (isDev) {
      win.loadURL('http://127.0.0.1:5173');
    } else {
      win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    }
    return win;
  }

  app.on('second-instance', (_event, commandLine) => {
    const files = extractFileArgs(commandLine);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (files.length && ipcCtx) ipcCtx.send('evt:openPaths', files);
    }
  });

  app.whenReady().then(() => {
    try {
      store = new Store(app.getPath('userData'));
      ipcCtx = registerIpc({
        getWindow: () => mainWindow,
        store,
        launchPathsRef,
      });
      createWindow();

      pollTimer = setInterval(() => {
        try { ipcCtx.pollExternal(); } catch (err) { logMainError(err); }
      }, 2000);
    } catch (err) {
      logMainError(err);
      app.quit();
    }
  });

  app.on('before-quit', () => {
    allowClose = true;
    app.__cjAllowClose = true;
    if (pollTimer) clearInterval(pollTimer);
    if (ipcCtx) ipcCtx.closeAll();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && store) createWindow();
  });

  process.on('uncaughtException', (err) => {
    logMainError(err);
  });
  process.on('unhandledRejection', (err) => {
    logMainError(err);
  });
}