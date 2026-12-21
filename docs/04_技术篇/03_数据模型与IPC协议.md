# 技术-03 · 数据模型与 IPC 协议

> 本文件是主进程与渲染进程之间的契约。修改任何 IPC 名称、字段或持久化格式时，必须同步改本文件、`electron/preload.cjs`、`electron/ipc.cjs` 与 `src/core/types.ts`。

## 1. 主进程 ↔ 渲染进程 IPC

所有通道使用 `ipcMain.handle` / `ipcRenderer.invoke`；事件使用 `webContents.send` / `ipcRenderer.on`。通道名为 `域:动作` 小驼峰。

### 1.1 窗口 `win:*`

| 通道 | 入参 | 返回 | 说明 |
|---|---|---|---|
| `win:minimize` | — | void | 最小化 |
| `win:toggleMaximize` | — | boolean | 切换最大化并返回当前是否最大化 |
| `win:close` | — | void | 请求关闭窗口（走脏文档确认） |
| `win:forceClose` | — | void | 跳过确认直接关闭（会话已保存后调用） |
| `win:isMaximized` | — | boolean | 查询 |
| `win:setFullscreen` | boolean | boolean | v1 不暴露 UI，保留 |

事件 `win:maximizeChanged` → `(maximized: boolean)`；事件 `win:beforeClose` → `()`（主进程拦截关闭后发给渲染端做脏检查）。

### 1.2 系统对话框 `dialog:*`

| 通道 | 入参 | 返回 |
|---|---|---|
| `dialog:openFiles` | — | `string[]`（取消返回 `[]`） |
| `dialog:saveAs` | `{defaultPath?: string, defaultName?: string}` | `string|null`（取消返回 `null`） |

打开过滤器：`文本文件`（txt, md, markdown, json, jsonc, xml, html, htm, css, js, mjs, cjs, ts, tsx, jsx, yaml, yml, csv, tsv, log, ini, conf, toml, env, py, sql, sh, bat, ps1）+ `所有文件 (*.*)`。保存过滤器：`文本文件 (*.txt)`、`Markdown (*.md)`、`所有文件 (*.*)`。

### 1.3 文档 `doc:*` 与 `huge:*`

| 通道 | 入参 | 返回 |
|---|---|---|
| `doc:open` | `{path: string, encoding?: EncodingId, forceNew?: boolean, encodingOnly?: boolean}` | `{doc, text?}`（大文件时 `text` 不存在，另有 `huge`） |
| `doc:close` | `{docId: string}` | `{ok: true}` |
| `doc:save` | `{path, text, encoding, eol, docId?}` | `{path, size, mtimeMs}` |
| `doc:readEncoding` | `{path, encoding}` | `{text, encoding, eol, size}`（重新以某编码打开完整编辑文档时使用，简化路径） |
| `huge:readViewport` | `{docId, startLine, count}` | `{lines: string[], startLine, truncated?}` |
| `huge:readFraction` | `{docId, fraction, count}` | `{lines, fraction}` |
| `huge:loadAll` | `{docId}` | `{text, size}`（>128 MiB 抛 `TOO_LARGE`） |
| `huge:search` | `{docId, jobId, query, options}` | 见 1.6 SearchResult |
| `huge:cancelSearch` | `{docId, jobId?}` | `{ok:true}` |
| `doc:reveal` | `{path}` | `{ok:boolean}` |

`doc:open` 成功返回的 `doc`：

```ts
interface OpenedDoc {
  docId: string;              // 完整编辑与极速模式都有
  path: string; name: string; size: number;
  mode: 'full' | 'huge';
  encoding: EncodingId; eol: 'LF'|'CRLF';
  language: string;           // 主进程按扩展名推断（与渲染端 languages.ts 规则一致）
  mtimeMs: number;
  binary?: boolean;           // 含 NUL，不创建 doc 记录，直接抛 BINARY_FILE
}
```

大文件额外返回 `huge`：

```ts
interface HugeOpenInfo {
  docId: string;
  firstLines: string[];       // 前 80 行（首个 256 KiB 读窗）
  lineCount: null;            // 索引完成前为 null
  charCount: number;          // 估算值（按编码规则）
  longestLineBytes: number;   // 初始未知为 0
  progress: number;           // 0..1
  editableLimit: 128 * 1024 * 1024;
  canLoadAll: boolean;        // size <= 128 MiB
}
```

`doc:save` 规则：`text` 使用 `\n` 换行；主进程按 `eol` 转为 `\r\n`（如需要），按 `encoding` 编码（`utf8-bom` 前置 EF BB BF；`utf16le`/`utf16be` 前置对应 BOM）并原子写入。返回写入后的 `size` 与 `mtimeMs`，并登记为自身写入（2 秒内该路径的 mtime 变化不触发外部修改事件）。

### 1.4 存储 `store:*`

| 通道 | 入参 | 返回 |
|---|---|---|
| `store:bootstrap` | — | `Bootstrap`（见 3.1） |
| `store:saveSettings` | `settings` 对象 | 合并后的 settings |
| `store:saveSession` | `session` 对象 | `{ok:true}` |
| `store:saveDraft` | `{tabId, text}` | `{ok:true, bytes}` |
| `store:clearDraft` | `{tabId}` | `{ok:true}` |
| `store:saveStats` | `{date, words, goal}` | `{ok:true}` |
| `recents:add` | `{path}` | `RecentItem[]`（更新后的完整列表） |
| `recents:remove` | `{path}` | `RecentItem[]` |
| `recents:clear` | — | `[]` |

### 1.5 剪贴板与系统 `clip:*` / `shell:*`

| 通道 | 入参 | 返回 |
|---|---|---|
| `clip:readText` | — | `string` |
| `clip:writeText` | `{text}` | `{ok:true}` |
| `shell:reveal` | `{path}` | `{ok:boolean}` |

### 1.6 搜索数据

请求 `options`：`{regex: boolean, caseSensitive: boolean, wholeWord: boolean}`。完整编辑通道的搜索在渲染进程 Web Worker 内完成，不走 IPC；极速模式走 `huge:search`。

```ts
interface SearchMatch {
  startLine: number; startCol: number; // 0 起始
  endLine: number;   endCol: number;   // 0 起始，endCol 为 exclusive
  preview: string;                     // 命中行片段（前后各约 40/60 字符）
  start?: number; end?: number;        // 字符偏移（完整编辑通道必填；极速模式为全文解码后偏移，仅参考）
}
interface SearchResult {
  ok: boolean;
  error?: string;                      // 正则非法等
  matches: SearchMatch[];
  totalFound: number;
  truncated: boolean;
  scannedBytes?: number;
  elapsedMs: number;
}
```

### 1.7 主进程 → 渲染进程事件

| 事件 | 载荷 | 触发 |
|---|---|---|
| `evt:hugeIndexProgress` | `{docId, progress, lines, scannedBytes}` | 索引 Worker 进度 |
| `evt:hugeIndexDone` | `{docId, totalLines, charCount, longestLineBytes, elapsedMs, checkpointsCount}` | 索引完成（检查点本体留在主进程） |
| `evt:hugeSearchProgress` | `{docId, jobId, scanned, size, found}` | 大文件搜索进度 |
| `evt:openPaths` | `string[]` | 第二实例启动参数 / `open-file` |
| `evt:beforeClose` | — | 用户点了窗口关闭，需渲染端检查脏文档 |
| `evt:externalChange` | `{docId, path, size, mtimeMs}` | 轮询发现磁盘文件被其他程序改动 |
| `evt:maximizeChanged` | `boolean` | 最大化状态变化 |

## 2. 预加载 API（`window.cj`）

`electron/preload.cjs` 通过 `contextBridge.exposeInMainWorld('cj', {...})` 暴露，且只暴露以下成员：

```ts
window.cj = {
  platform: 'win32',
  isE2E: boolean,
  win: { minimize(), toggleMaximize(), close(), forceClose(), isMaximized(), setFullscreen(flag),
         onMaximizeChange(cb), onBeforeClose(cb) },
  dialog: { openFiles(), saveAs({defaultPath, defaultName}) },
  doc: { open({path, encoding, forceNew, encodingOnly}), close(docId), save({path,text,encoding,eol,docId}),
         readEncoding({path,encoding}), reveal(path), onExternalChange(cb),
         onIndexProgress(cb), onIndexDone(cb), onSearchProgress(cb),
         readViewport(docId,startLine,count), readFraction(docId,fraction,count),
         loadAll(docId), search({docId,jobId,query,options}), cancelSearch({docId,jobId}) },
  store: { bootstrap(), saveSettings(s), resetSettings(), saveSession(s), saveDraft(tabId,text),
           clearDraft(tabId), saveStats(s) },
  recents: { add(path), remove(path), clear() },
  clip: { readText(), writeText(text) },
  getLaunchPaths(),            // 启动参数携带的文件（主实例）
  onOpenPaths(cb),             // 第二实例/系统打开文件时推送
  getPathForFile(file),        // 包装 webUtils.getPathForFile（Electron 32+ 拖放取路径）
};
```

- 每个 `onXxx(cb)` 返回取消订阅函数；内部 `ipcRenderer.removeListener`。
- 所有方法把错误变成 `Error` 抛给渲染端（`ipcRenderer.invoke` 原生行为），错误消息包含主进程抛出的中文说明。

## 3. 持久化文件（`app.getPath('userData')`）

测试可用环境变量 `CJ_USER_DATA` 重定向用户数据目录（E2E 必须设置，避免污染真实设置）。

### 3.1 `store:bootstrap` 返回结构

```ts
interface Bootstrap {
  settings: Settings;        // 与 DEFAULT_SETTINGS 合并后的完整对象
  session: Session | null;   // 见 3.4
  recents: RecentItem[];     // {path,name,dir,size,mtimeMs,openedAt}
  stats: WritingStats;       // {date:'YYYY-MM-DD', words:number, goal:number}（读时跨日归零）
  drafts: Record<string,string>; // tabId → 草稿全文（仅 session 中标记 draft:true 的标签）
  window: {maximized:boolean};
}
```

### 3.2 `settings.json`

字段与默认值见功能-05 第 6 节；`store.cjs` 使用 `{...DEFAULTS, ...saved}` 合并，防止缺字段。窗口尺寸单独存 `window.json`：`{width,height,x,y,maximized}`。

### 3.3 `recents.json` / `stats.json`

- `recents.json`：`RecentItem[]`，最多 12 条，按 `openedAt` 倒序，同一路径仅一条。`add` 时 `stat` 文件，不存在不添加。
- `stats.json`：`{date, words, goal}`；`bootstrap` 若 `date !== 今天本地日期` 返回 `{date:今天, words:0, goal}`（goal 保留），不立即写盘。

### 3.4 `session.json`

```ts
interface Session {
  version: 1;
  activeTabId: string | null;
  sidebarTab: 'files' | 'outline';
  sidebarCollapsed: boolean;
  tabs: Array<{
    id: string; path: string | null; name: string;
    dirty: boolean; encoding: EncodingId; eol: 'LF'|'CRLF';
    language: string; wrap: boolean; previewOpen: boolean;
    cursor: {line:number, col:number};
    scrollTopRow: number;       // 近似视觉行号，恢复时乘以行高
    draft?: boolean;            // 是否有对应草稿文件
    savedAt?: number | null;
  }>;
}
```

### 3.5 草稿 `drafts/<tabId>.txt`

- UTF-8 纯文本存全文（`\n` 换行）；`tabId` 为主进程/渲染端生成的 `tab-<时间戳>-<随机>` 安全字符。
- `store:saveDraft` 用原子写（临时文件 + rename），失败静默返回错误（不打断输入，下一次重试）。
- `store:clearDraft` 删除文件，忽略 `ENOENT`。

## 4. 渲染端核心数据结构

### 4.1 位置与选区

```ts
interface Pos { line: number; col: number }               // 均 0 起始；col 为 UTF-16 代码单元 Gap
interface Selection { anchor: Pos | null; focus: Pos }
```

### 4.2 `TextModel`（`src/core/textModel.ts`）

```ts
class TextModel {
  lines: string[];            // 逻辑行，不含换行符
  version: number;            // 每次内容变化 +1
  totalChars: number;         // 全部逻辑行字符数之和（不含换行符）
  undoStack: UndoEntry[];     // 上限 500
  redoStack: UndoEntry[];
  constructor(text: string)   // text 的 \r\n 与 \r 统一为 \n 后按 \n 拆分
  get lineCount(): number
  get length(): number        // totalChars + (lineCount - 1)，等价 getText().length
  getText(): string           // lines.join('\n')
  lineAt(i: number): string
  clampPos(p: Pos): Pos
  applyEdit(startLine,startCol,endLine,endCol,replacement, beforeCursor?, afterCursor?): {endLine,endCol,lineDelta}
  applyEditsGrouped(edits, beforeCursor?, afterCursor?): void   // 单步撤销组
  undo(): {pos: Pos, changed: boolean} | null   // 返回应恢复的光标位置
  redo(): {pos: Pos, changed: boolean} | null
  canUndo(): boolean; canRedo(): boolean
  posAtOffset(offset: number): Pos               // 供搜索结果/文本工具使用
}
```

撤销条目：

```ts
type UndoEntry =
  | { kind: 'edit'; startLine: number; before: string[]; after: string[]; beforeCursor: Pos; afterCursor: Pos }
  | { kind: 'group'; entries: UndoEntry[]; beforeCursor: Pos; afterCursor: Pos };
```

- `applyEditsGrouped`：`edits` 按位置从后往前排序后依次应用，把生成的 `edit` 条目按应用顺序放入 `group.entries`；`undo` 时逆序遍历 `entries`，`redo` 时正序。
- 所有 `applyEdit` 会清空 `redoStack`；推入 `undoStack` 超过 500 条时丢弃最旧的。

### 4.3 `VirtualLayout`（`src/core/layout.ts`）

```ts
interface VisualRow { line: number; start: number; end: number } // 逻辑行的 [start,end) 列区间
class VirtualLayout {
  wrap: boolean; rows: VisualRow[] | null; lineRowStart: number[] | null;
  totalRows: number; maxRowWidth: number; spaceWidth: number; tabSize: number; colsPerRow: number; // colsPerRow 仅作调试/兼容
  rebuild(lines: string[], maxRowWidthPx: number, wrap: boolean, tabSize: number, spaceWidth?: number): void
  applyEdit(startLine: number, oldLineCount: number, insertedLines: string[]): void // 局部重排受影响行并平移后续行号
  rowOf(pos: Pos): number
  rowInfo(row: number, lines: string[]): VisualRow
  posAt(row: number, colInRow: number, lines: string[]): Pos
  posFromX(row: number, xPx: number, lines: string[]): Pos
  xOfPos(pos: Pos, lines: string[]): number                 // 相对正文左边缘的像素
  widthBetween(line: string, startCol: number, endCol: number): number
}
setCharMeasurer(fn: ((cp: number) => number) | null): void  // 由编辑器注入 canvas 像素测量；null 回退列宽近似
```

- 折行宽度计算函数 `displayCols(text, start?, end?, tabSize=4)`：ASCII 可打印与半角 = 1；CJK/全角/emoji（码点 ≥ 0x1100 的宽字符近似）= 2；Tab 推进到下一个 tabSize 倍数；组合字符宽度 0。
- 折行算法：逐码点累计像素宽（`measureText` + 字距，按码点缓存）；加入当前码点会超过 `maxRowWidthPx` 且当前行已有内容时，在该码点前断行；段区间为 `[segmentStartCodeUnit, breakCodeUnit)`；最后一个视觉行 `end = line.length`。空行产生一个 `[0,0)` 视觉行。
- `rowOf`：换行模式用 `lineRowStart[line]` 起步，向后找到 `col < row.end` 或最后一行；非换行模式直接返回 `line`（clamp）。
- 复杂度：重建 O(字符数)；只在文档打开、宽度/字号/换行设置变化时全量重建；单次编辑用 `applyEdit` 只重排受影响逻辑行。是否允许自动换行由调用方通过 `wrapAllowed(lineCount, totalChars)` 判断（≤300,000 行且 ≤12,000,000 字符）。

### 4.4 `Highlighter`（`src/core/highlighter.ts`）

```ts
interface Token { text: string; cls: string } // cls ∈ ''|'k'|'s'|'n'|'c'|'t'|'f'|'l'
function highlightSegment(text: string, language: string, state?: {inBlockComment?: boolean}): Token[]
```

- 只对可见视觉行片段调用；单行 >20,000 字符直接返回 `[{text, cls:''}]`。
- `token.cls` 映射到 CSS 类 `.tk-k` 等（键、字符串、数字、注释、标签、函数名、字面量）。
- 语言规则见技术-05 第 4 节。v1 无跨行块注释状态传递（多行注释的每一行按行内独立判断 `/*`、`*`、`*/` 简化着色）。

### 4.5 `VirtualEditor` 公开接口（`src/editor/VirtualEditor.ts`）

```ts
interface EditorOptions {
  model: TextModel; settings: EditorSettings; language: string;
  initialState?: { cursor: Pos; anchor?: Pos|null; scrollRow?: number };
  wrap?: boolean;             // 由 EditorHost 从 DocTab.wrap 注入
}
class VirtualEditor {
  readonly kind = 'full';
  model: TextModel; language: string;
  cursor: Pos; anchor: Pos | null;
  // 事件回调（由 EditorHost/App 赋值）
  onChange?: (source: 'edit'|'undo'|'redo'|'bulk') => void;
  onCursor?: () => void; onScroll?: () => void; onCopy?: () => void;
  onFocusChange?: (focused: boolean) => void;
  // 文本与选区
  getText(): string; getSelectedText(): string; getSelectionRange(): {start:Pos,end:Pos}|null;
  setCursor(pos: Pos, extend?: boolean): void;
  selectAll(): void;
  insertText(text: string): void;            // 替换选区
  deleteSelection(): boolean;
  applyReplacement(start: Pos, end: Pos, replacement: string, source?: string): void; // 单次撤销
  copy(): Promise<string>; cut(): Promise<string>; paste(): Promise<void>;
  undo(): void; redo(): void;
  // 查找
  setSearch(matches: SearchMatch[], currentIndex: number): void;
  clearSearch(): void;
  gotoLine(line: number): void; revealPos(pos: Pos, center?: boolean): void;
  // 视图与设置
  updateSettings(settings: Partial<EditorSettings>, focusDim?: boolean): void;
  setLanguage(lang: string): void;
  setWrapPreference(wrap: boolean): void; getWrapPreference(): boolean;
  notifyModelBulkChange(): void;
  resize(): void;                            // 由 ResizeObserver 调用
  focus(): void; blur(): void; isFocused(): boolean;
  scrollToRow(row: number): void; getScrollRow(): number; getScrollFraction(): number;
  schedulePaint(): void; paint(): void; destroy(): void;
}
```

### 4.6 `HugeAdapter` 公开接口（`src/editor/HugeAdapter.ts`）

与 `VirtualEditor` 在 `EditorHost` 中通过鸭子类型协作，v1 仅实现只读所需：

```ts
class HugeAdapter {
  readonly kind = 'huge';
  readonly docId: string; language: string;
  onRequestLoadAll?: () => void;   // 点击「载入完整编辑」
  onScrollState?: () => void;      // 滚动后通知状态栏刷新
  constructor(container: HTMLElement, opts:{docId, firstLines, language, settings, canLoadAll, size?, hugeInfo?})
  updateHugeInfo(info): void        // 索引进度/完成（完成时切到按行模式）
  updateSettings(patch): void
  scrollToLine(line: number): void  // 索引完成后立即读取；未完成时暂存为 pendingLine
  getApproxTopLine(): number
  searchEnabled = true
  setSearchActive(flag): void
  focus(): void; getVisibleText(): string; schedulePaint(): void; paint(): void; resize(): void; destroy(): void
}
```

> 编辑器舞台共享同一套 DOM 约定：`.ed-gutter`（行号槽）+ `.ed-rows-viewport > .ed-rows`（可见行层，`translate3d`）+ `.ed-overlay`（选区/光标/命中覆盖层）+ `.ed-scroller > .ed-spacer`（原生滚动条）。`HugeAdapter` 额外在顶部渲染 `.huge-bar`（只读徽标、索引进度、载入完整编辑按钮）。

### 4.7 `Settings`

```ts
interface Settings {
  theme: 'warm'|'xuan'|'mist'|'sakura'|'pine'|'night';
  fontFamily: 'serif'|'sans'|'mono';
  fontSize: number;        // 13..28
  lineHeight: number;      // 1.4..2.2
  paperWidth: 'wide'|'medium'|'narrow';
  showLineNumbers: boolean;
  letterSpacing: number;   // 0..0.05
  tabSize: 2|4|8;
  wrapByDefault: boolean;
  typewriter: boolean;
  autoSaveDraft: boolean;
  dailyGoal: number;       // 200..20000
}
```

## 5. 数据一致性规则

1. `Tab.model` 是全文的唯一事实来源；`VirtualEditor.model` 与其为同一引用。任何替换操作必须经过 `model.applyEdit/applyEditsGrouped`，禁止直接改 `lines`。
2. 极速模式的唯一事实来源是磁盘文件 + 主进程 `HugeFileEngine`；渲染端仅持视口缓存，不保存全文（`loadAll` 切换完整编辑后除外）。
3. `tab.dirty` 由 App 根据 `model.version !== tab.savedVersion` 与草稿恢复标记维护；撤销回到保存时的版本时仍保持脏（v1 简化，不比较内容）。
4. `recents` 只由 App 通过 `recents:*` 更新，主进程返回全量新列表后替换。
5. 会话与草稿写入失败不影响编辑；错误仅记录到控制台与 Toast（草稿失败时状态栏显示「草稿保存失败」）。