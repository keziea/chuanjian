'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

function on(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const listener = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api = {
  platform: process.platform,
  isE2E: process.argv.includes('--cj-e2e'),

  win: {
    minimize: () => ipcRenderer.invoke('win:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('win:toggleMaximize'),
    close: () => ipcRenderer.invoke('win:close'),
    forceClose: () => ipcRenderer.invoke('win:forceClose'),
    isMaximized: () => ipcRenderer.invoke('win:isMaximized'),
    setFullscreen: (flag) => ipcRenderer.invoke('win:setFullscreen', !!flag),
    onMaximizeChange: (cb) => on('evt:maximizeChanged', cb),
    onBeforeClose: (cb) => on('evt:beforeClose', cb),
  },

  dialog: {
    openFiles: () => ipcRenderer.invoke('dialog:openFiles'),
    saveAs: (payload) => ipcRenderer.invoke('dialog:saveAs', payload || {}),
  },

  doc: {
    open: (payload) => ipcRenderer.invoke('doc:open', payload || {}),
    close: (docId) => ipcRenderer.invoke('doc:close', { docId }),
    save: (payload) => ipcRenderer.invoke('doc:save', payload || {}),
    readEncoding: (payload) => ipcRenderer.invoke('doc:readEncoding', payload || {}),
    reveal: (path) => ipcRenderer.invoke('doc:reveal', { path }),
    onExternalChange: (cb) => on('evt:externalChange', cb),
    onIndexProgress: (cb) => on('evt:hugeIndexProgress', cb),
    onIndexDone: (cb) => on('evt:hugeIndexDone', cb),
    onSearchProgress: (cb) => on('evt:hugeSearchProgress', cb),
    readViewport: (docId, startLine, count) => ipcRenderer.invoke('huge:readViewport', { docId, startLine, count }),
    readFraction: (docId, fraction, count) => ipcRenderer.invoke('huge:readFraction', { docId, fraction, count }),
    loadAll: (docId) => ipcRenderer.invoke('huge:loadAll', { docId }),
    search: (payload) => ipcRenderer.invoke('huge:search', payload || {}),
    cancelSearch: (payload) => ipcRenderer.invoke('huge:cancelSearch', payload || {}),
  },

  store: {
    bootstrap: () => ipcRenderer.invoke('store:bootstrap'),
    saveSettings: (settings) => ipcRenderer.invoke('store:saveSettings', settings || {}),
    resetSettings: () => ipcRenderer.invoke('store:resetSettings'),
    saveSession: (session) => ipcRenderer.invoke('store:saveSession', session || {}),
    saveDraft: (tabId, text) => ipcRenderer.invoke('store:saveDraft', { tabId, text }),
    clearDraft: (tabId) => ipcRenderer.invoke('store:clearDraft', { tabId }),
    saveStats: (stats) => ipcRenderer.invoke('store:saveStats', stats || {}),
  },

  recents: {
    add: (path) => ipcRenderer.invoke('recents:add', { path }),
    remove: (path) => ipcRenderer.invoke('recents:remove', { path }),
    clear: () => ipcRenderer.invoke('recents:clear'),
  },

  clip: {
    readText: () => ipcRenderer.invoke('clip:readText'),
    writeText: (text) => ipcRenderer.invoke('clip:writeText', { text: String(text == null ? '' : text) }),
  },

  getLaunchPaths: () => ipcRenderer.invoke('app:launchPaths'),
  onOpenPaths: (cb) => on('evt:openPaths', cb),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return (file && file.path) || '';
    }
  },
};

contextBridge.exposeInMainWorld('cj', api);