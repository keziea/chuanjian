'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SETTINGS = {
  theme: 'warm',
  fontFamily: 'serif',
  fontSize: 17,
  lineHeight: 1.9,
  paperWidth: 'wide',
  showLineNumbers: true,
  letterSpacing: 0,
  tabSize: 4,
  wrapByDefault: true,
  typewriter: false,
  autoSaveDraft: true,
  dailyGoal: 2000,
};

const THEMES = ['warm', 'xuan', 'mist', 'sakura', 'pine', 'night'];
const FONT_FAMILIES = ['serif', 'sans', 'mono'];
const PAPER_WIDTHS = ['wide', 'medium', 'narrow'];

function clamp(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function localDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sanitizeTabId(tabId) {
  const s = String(tabId || '');
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(s)) throw new Error('非法的草稿标识');
  return s;
}

function mergeSettings(input) {
  const s = input && typeof input === 'object' ? input : {};
  const out = { ...DEFAULT_SETTINGS };
  if (THEMES.includes(s.theme)) out.theme = s.theme;
  if (FONT_FAMILIES.includes(s.fontFamily)) out.fontFamily = s.fontFamily;
  if (PAPER_WIDTHS.includes(s.paperWidth)) out.paperWidth = s.paperWidth;
  out.fontSize = Math.round(clamp(s.fontSize, 13, 28, DEFAULT_SETTINGS.fontSize));
  out.lineHeight = Math.round(clamp(s.lineHeight, 1.4, 2.2, DEFAULT_SETTINGS.lineHeight) * 10) / 10;
  out.letterSpacing = Math.round(clamp(s.letterSpacing, 0, 0.05, 0) * 100) / 100;
  out.tabSize = [2, 4, 8].includes(Number(s.tabSize)) ? Number(s.tabSize) : 4;
  out.showLineNumbers = s.showLineNumbers !== false;
  out.wrapByDefault = s.wrapByDefault !== false;
  out.typewriter = s.typewriter === true;
  out.autoSaveDraft = s.autoSaveDraft !== false;
  out.dailyGoal = Math.round(clamp(s.dailyGoal, 200, 20000, DEFAULT_SETTINGS.dailyGoal));
  return out;
}

class Store {
  constructor(userDataDir) {
    this.root = userDataDir;
    this.files = {
      settings: path.join(userDataDir, 'settings.json'),
      session: path.join(userDataDir, 'session.json'),
      recents: path.join(userDataDir, 'recents.json'),
      stats: path.join(userDataDir, 'stats.json'),
      window: path.join(userDataDir, 'window.json'),
    };
    this.draftsDir = path.join(userDataDir, 'drafts');
    this.logsDir = path.join(userDataDir, 'logs');
    fs.mkdirSync(this.draftsDir, { recursive: true });
    fs.mkdirSync(this.logsDir, { recursive: true });
  }

  _readJson(file, fallback) {
    try {
      const raw = fs.readFileSync(file, 'utf8');
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  _writeJsonAtomic(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
    const text = JSON.stringify(data, null, 2);
    fs.writeFileSync(tmp, text, 'utf8');
    try {
      fs.renameSync(tmp, file);
    } catch (err) {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      throw err;
    }
  }

  getSettings() {
    return mergeSettings(this._readJson(this.files.settings, {}));
  }

  saveSettings(input) {
    const merged = mergeSettings({ ...this.getSettings(), ...(input || {}) });
    this._writeJsonAtomic(this.files.settings, merged);
    return merged;
  }

  resetSettings() {
    this._writeJsonAtomic(this.files.settings, DEFAULT_SETTINGS);
    return { ...DEFAULT_SETTINGS };
  }

  getWindowState() {
    const s = this._readJson(this.files.window, null);
    if (!s || typeof s !== 'object') return { width: 1440, height: 900, x: null, y: null, maximized: false };
    return {
      width: clamp(s.width, 1024, 6000, 1440),
      height: clamp(s.height, 660, 4000, 900),
      x: Number.isFinite(Number(s.x)) ? Number(s.x) : null,
      y: Number.isFinite(Number(s.y)) ? Number(s.y) : null,
      maximized: s.maximized === true,
    };
  }

  saveWindowState(state) {
    try {
      this._writeJsonAtomic(this.files.window, {
        width: Math.round(Number(state.width) || 1440),
        height: Math.round(Number(state.height) || 900),
        x: Number.isFinite(Number(state.x)) ? Math.round(Number(state.x)) : null,
        y: Number.isFinite(Number(state.y)) ? Math.round(Number(state.y)) : null,
        maximized: !!state.maximized,
      });
    } catch {
      // 窗口状态写失败不影响使用
    }
  }

  getRecents() {
    const arr = this._readJson(this.files.recents, []);
    return Array.isArray(arr) ? arr.filter((x) => x && typeof x.path === 'string').slice(0, 12) : [];
  }

  _saveRecents(arr) {
    this._writeJsonAtomic(this.files.recents, arr);
    return arr;
  }

  addRecent(filePath) {
    let st;
    try {
      st = fs.statSync(filePath);
    } catch {
      return this.getRecents();
    }
    if (!st.isFile()) return this.getRecents();
    const resolved = path.resolve(filePath);
    const list = this.getRecents().filter((x) => path.resolve(x.path) !== resolved);
    list.unshift({
      path: resolved,
      name: path.basename(resolved),
      dir: path.dirname(resolved),
      size: st.size,
      mtimeMs: st.mtimeMs,
      openedAt: Date.now(),
    });
    return this._saveRecents(list.slice(0, 12));
  }

  removeRecent(filePath) {
    const resolved = path.resolve(filePath);
    return this._saveRecents(this.getRecents().filter((x) => path.resolve(x.path) !== resolved));
  }

  clearRecents() {
    return this._saveRecents([]);
  }

  getStats() {
    const today = localDateStr();
    const saved = this._readJson(this.files.stats, null) || {};
    const goal = Math.round(clamp(saved.goal, 200, 20000, 2000));
    if (saved.date !== today) return { date: today, words: 0, goal };
    return { date: today, words: Math.max(0, Math.round(Number(saved.words) || 0)), goal };
  }

  saveStats(input) {
    const cur = this.getStats();
    const next = {
      date: localDateStr(),
      words: Math.max(0, Math.round(Number(input && input.words != null ? input.words : cur.words) || 0)),
      goal: Math.round(clamp(input && input.goal != null ? input.goal : cur.goal, 200, 20000, 2000)),
    };
    this._writeJsonAtomic(this.files.stats, next);
    return next;
  }

  getSession() {
    const s = this._readJson(this.files.session, null);
    if (!s || typeof s !== 'object' || s.version !== 1 || !Array.isArray(s.tabs)) return null;
    return s;
  }

  saveSession(session) {
    const safe = {
      version: 1,
      activeTabId: session && session.activeTabId != null ? session.activeTabId : null,
      sidebarTab: session && session.sidebarTab === 'outline' ? 'outline' : 'files',
      sidebarCollapsed: !!(session && session.sidebarCollapsed),
      tabs: Array.isArray(session && session.tabs) ? session.tabs.slice(0, 40).map((t) => ({
        id: String(t.id || ''),
        path: t.path ? String(t.path) : null,
        name: String(t.name || '未命名'),
        dirty: !!t.dirty,
        encoding: String(t.encoding || 'utf8'),
        eol: t.eol === 'CRLF' ? 'CRLF' : 'LF',
        language: String(t.language || 'plaintext'),
        wrap: !!t.wrap,
        previewOpen: !!t.previewOpen,
        cursor: { line: Math.max(0, Math.floor(Number(t.cursor && t.cursor.line) || 0)), col: Math.max(0, Math.floor(Number(t.cursor && t.cursor.col) || 0)) },
        scrollTopRow: Math.max(0, Math.floor(Number(t.scrollTopRow) || 0)),
        draft: !!t.draft,
        savedAt: t.savedAt || null,
      })) : [],
    };
    this._writeJsonAtomic(this.files.session, safe);
    return { ok: true };
  }

  _draftPath(tabId) {
    return path.join(this.draftsDir, sanitizeTabId(tabId) + '.txt');
  }

  saveDraft(tabId, text) {
    const file = this._draftPath(tabId);
    const tmp = file + '.' + process.pid + '.tmp';
    const data = Buffer.from(String(text == null ? '' : text), 'utf8');
    fs.writeFileSync(tmp, data);
    try {
      fs.renameSync(tmp, file);
    } catch (err) {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      throw err;
    }
    return { ok: true, bytes: data.length };
  }

  loadDraft(tabId) {
    try {
      return fs.readFileSync(this._draftPath(tabId), 'utf8');
    } catch {
      return null;
    }
  }

  clearDraft(tabId) {
    try {
      fs.unlinkSync(this._draftPath(tabId));
    } catch {
      // 不存在则忽略
    }
    return { ok: true };
  }

  cleanupOrphanDrafts(validIds) {
    const valid = new Set(validIds);
    try {
      for (const name of fs.readdirSync(this.draftsDir)) {
        const id = name.replace(/\.txt$/, '');
        if (!valid.has(id) && /^[A-Za-z0-9_-]+$/.test(id)) {
          try { fs.unlinkSync(path.join(this.draftsDir, name)); } catch { /* ignore */ }
        }
      }
    } catch {
      // 忽略清理错误
    }
  }

  bootstrap(winState) {
    const settings = this.getSettings();
    const session = this.getSession();
    const drafts = {};
    let changed = false;
    if (session) {
      for (const t of session.tabs) {
        if (t.draft) {
          const text = /^[A-Za-z0-9_-]+$/.test(t.id) ? this.loadDraft(t.id) : null;
          if (text != null) drafts[t.id] = text;
          else { t.draft = false; changed = true; }
        }
      }
    }
    return {
      settings,
      session,
      recents: this.getRecents(),
      stats: this.getStats(),
      drafts,
      window: { maximized: !!(winState && winState.maximized) },
      sessionRepaired: changed,
    };
  }
}

module.exports = {
  Store,
  DEFAULT_SETTINGS,
  mergeSettings,
  localDateStr,
  sanitizeTabId,
};