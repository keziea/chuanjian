<p align="center">
  <img src="docs/assets/readme/hero.png" alt="川笺 Chuanjian — 万卷如川，落笔从容" width="100%">
</p>

<p align="center">
  <a href="https://github.com/keziea/chuanjian/releases/download/v1.0.2/Chuanjian-Setup-1.0.2.exe"><img src="docs/assets/readme/download-setup.png" alt="下载安装版 Chuanjian-Setup-1.0.2.exe（82.6 MB）" width="49%"></a>
  <a href="https://github.com/keziea/chuanjian/releases/download/v1.0.2/Chuanjian-1.0.2-Portable.7z"><img src="docs/assets/readme/download-portable.png" alt="下载压缩包 Chuanjian-1.0.2-Portable.7z（67.9 MB）" width="49%"></a>
</p>

<p align="center">
  <a href="https://github.com/keziea/chuanjian/releases/download/v1.0.2/Chuanjian-Setup-1.0.2.exe"><b>立即下载安装版（.exe · 82.6 MB）</b></a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="https://github.com/keziea/chuanjian/releases/download/v1.0.2/Chuanjian-1.0.2-Portable.7z"><b>立即下载压缩包（.7z · 67.9 MB）</b></a>
</p>

<p align="center"><b>V1.0.2 正式版</b> · Windows 10 / 11 x64 · 完全离线 · 本地优先 · MIT</p>

> **点击上方两张卡片即可直接下载。**
> **安装版**：双击按向导安装，可自选安装位置；选择父目录后会自动追加专属英文子目录 `chuanjian-editor`（例如选 `E:\` 即装到 `E:\chuanjian-editor`，选 `E:\Apps` 即装到 `E:\Apps\chuanjian-editor`），自动创建桌面与开始菜单快捷方式并带卸载程序。向导里还可选择 **「设为默认文本编辑器」**：为 TXT、LOG、MD、JSON、CSV、XML、INI、YAML 等 16 种常见文本格式登记打开方式，点「完成」后自动打开 Windows「默认应用 → 川笺」页面让你确认一次。
> **压缩包**：免安装绿色版（`.7z`），解压到任意文件夹，打开 `川笺-1.0.2-绿色版\川笺.exe` 即用，不写注册表。
>
> 两个文件托管在 [GitHub 发行版 v1.0.2](https://github.com/keziea/chuanjian/releases/tag/v1.0.2)；若卡片未加载，可用上面的文字链接。安装包尚未购买 Windows 代码签名证书，首次运行可能出现 SmartScreen 提示，请点「更多信息 → 仍要运行」。

---

## 关于川笺

**川笺（Chuanjian）** 是一张护眼、安静、对超大文本毫无畏惧的 Windows 本地文字工作台。

很多文本编辑器一打开几 MB 的 TXT 就开始卡，几十 MB 的日志几乎打不开；川笺换了一条路：**不把整本书一次塞进编辑器**。小文件进入完整编辑通道，尽情改写；大文件进入「极速模式」，只读开头一块先让你立刻看到文字，后台建立稀疏行索引，滚到哪里读到哪里。1 GiB 的日志也能在 15 毫秒内看到第一屏，而且怎么滚都不掉帧。

它不联网、不登录、不上传，所有文字只留在本机。名字取自「川」——万卷如川，连绵不绝；也取「笺」——一张纸，一支笔，落笔从容。

## 三件最要紧的事

| | 川笺的做法 |
|---|---|
| **一点就开** | 超过 48 MiB 的文件不整读：同步取前 256 KiB、解出前 80 行立即上屏；后台 Worker 4 MiB 一块扫描稀疏索引。1 GiB 日志首屏 15 ms、索引 1.73 s。 |
| **怎么滑都不卡** | 只渲染可见行（DOM 恒 ≤ 可见行 + 2，上限 80）；极速模式 320 行视口块、距块尾 64 行提前预取、快速拖动丢弃过期块；165 Hz 屏实测连续快速滚动 90 帧 **0 帧掉帧**。 |
| **看着舒服** | 默认「暖笺」暖纸色，像台灯下的米色稿纸；另有宣纸、雾青、樱霞、松墨、夜航五套主题；宋体 / 黑体 / 等宽三族，字号、行高、字距、纸宽都能细调。 |

## 界面一览

<p align="center"><img src="docs/assets/readme/screen-editor.png" alt="川笺 暖笺主题编辑界面" width="100%"></p>

*默认「暖笺」主题：左侧文书与会话，中间纸面编辑舞台，语法高亮、行号、暖色状态栏；顶部是自绘标题栏与工具栏。*

<p align="center"><img src="docs/assets/readme/screen-preview.png" alt="Markdown 分屏预览与大纲" width="100%"></p>

*Markdown 分屏实时预览：左侧编辑、右侧排版预览、最左自动生成大纲；原始 HTML 与脚本不会执行。*

<p align="center"><img src="docs/assets/readme/screen-huge.png" alt="极速模式打开 72 MiB 日志" width="100%"></p>

*72 MiB 日志进入极速只读模式：顶部提示索引完成与总行数，首屏已可阅读，界面不冻结。*

<p align="center"><img src="docs/assets/readme/screen-huge-search.png" alt="极速模式流式查找" width="100%"></p>

*极速模式流式查找：后台分块扫描，全文不进内存，命中数、进度与跳转照常可用。*

| 夜航 · 深色主题 | 樱霞 · 暖粉纸色 |
| --- | --- |
| <img src="docs/assets/readme/screen-night.png" alt="夜航深色主题" width="100%"> | <img src="docs/assets/readme/screen-sakura.png" alt="樱霞主题" width="100%"> |
| *夜航：深夜写作不刺眼。* | *樱霞：柔和樱粉纸面。* |
| **设置面板** | **CSV 表格预览** |
| <img src="docs/assets/readme/screen-settings.png" alt="设置面板" width="100%"> | <img src="docs/assets/readme/screen-csv.png" alt="CSV 表格预览" width="100%"> |
| *主题、字体、字号、行高、纸宽、字距一处调好。* | *CSV / TSV 直接预览成表格，支持引号转义。* |

<p align="center"><img src="docs/assets/readme/screen-palette.png" alt="命令面板" width="100%"></p>

*命令面板（`Ctrl+Shift+P`）：所有功能可搜索、可执行，带禁用原因提示。*

## 它能做什么

### 打开与浏览

- **多标签**：`Ctrl+N` 新建、`Ctrl+O` 打开、拖放文件到窗口、`Ctrl+Tab` 切换；最多 12 条最近文件，启动可恢复上次会话。
- **草稿保护**：编辑后每 4 秒自动落盘草稿；突然断电或崩溃，下次启动可恢复未保存内容。
- **外部修改提示**：文件在别的软件里被改动时，2 秒级轮询发现并提示「重新载入 / 忽略」。
- **八种编码 + 换行保真**：UTF-8、UTF-8 BOM、UTF-16 LE/BE、GB18030、Big5、Shift_JIS、Windows-1252 自动探测；LF / CRLF 原样保留，可另存为其他编码。
- **原子保存**：先写临时文件再替换，保存失败不会写坏原文件。

### 编辑

- 自研虚拟编辑器，不使用 CodeMirror / Monaco / contenteditable：拖选、双击选词、三击选行、Shift+方向键、Home / End、Ctrl+Home / End、PgUp / PgDn、Tab 多行缩进、自动缩进。
- 语法高亮覆盖 Markdown、JSON/JSONC、HTML、XML、CSS、JS/TS、YAML、INI、TOML、SQL、Python、Shell 等。
- 撤销 / 重做 500 步；自动换行按真实字体像素折行，长英文、中文、Emoji、Tab 不越界。
- 键盘焦点由隐藏输入层承接，支持中文输入法组合输入。

### 查找替换与文本工具

- `Ctrl+F` 查找、`Ctrl+H` 替换：区分大小写、全词匹配、正则、实时计数、上 / 下一个（Enter / Shift+Enter / F3）、全部替换并可**一步撤销**。
- 文本工具：转大写 / 小写 / 标题式、按行升序 / 降序、去重、删除空行、修剪行尾、JSON 格式化 / 压缩、Base64 编码 / 解码、插入日期时间。
- 1 GiB 级大文件查找在 Worker 中流式完成：全文不进渲染进程内存。

### 预览与大纲

- **Markdown**：标题、列表、任务、表格、引用、代码块；原始 HTML 不执行，外链图片以占位显示。
- **HTML**：在 `sandbox` iframe 中渲染，脚本禁用。
- **TXT 阅读视图**：自动识别「第 X 章」并排版成舒适段落。
- **JSON / JSONC**：校验并格式化展示；非法时给出错误位置提示，不崩溃。
- **CSV / TSV**：自动识别分隔符并渲染为表格。
- **大纲**：Markdown 标题树与 TXT 章节自动生成大纲，点击跳转。

### 界面与主题

- 六套主题：**暖笺（默认）**、宣纸、雾青、樱霞、松墨、夜航。
- 字体：宋体 / 黑体 / 等宽；字号 13–28 px、行高 1.4–2.2、字距、纸宽（宽 / 中 / 窄）可调。
- **专注模式**（`Ctrl+Shift+F`）：隐藏多余外壳，只留下文字；**打字机模式**：当前行始终保持在视野中央。
- **今日笔耕**：只增不减的本地字数统计，跨日自动归零。

### 效率与安全

- **命令面板** `Ctrl+Shift+P`：模糊搜索全部命令，附带快捷键与不可用原因。
- **快速打开** `Ctrl+P`：从最近文件立刻定位。
- **跳转到行** `Ctrl+G`；极速模式也能精确跳行。
- 完全离线：没有网络请求、没有遥测、没有账号；权限保持 `contextIsolation + sandbox`，渲染进程无法直接碰文件系统。

## 支持格式与编码

| 类别 | 支持 |
|---|---|
| 为主要编辑对象 | `TXT`、`LOG`、`MD`、`JSON`、`JSONC`、`CSV`、`TSV` |
| 语法高亮 / 预览 | Markdown、JSON/JSONC、HTML、XML、CSS、JavaScript/TypeScript、YAML、INI、TOML、SQL、Python、Shell、CSV/TSV、TXT |
| 编码 | UTF-8、UTF-8 BOM、UTF-16 LE、UTF-16 BE、GB18030、Big5、Shift_JIS、Windows-1252 |
| 换行 | LF、CRLF（自动探测并原样保存） |
| 大文件 | > 48 MiB 自动进入极速只读；≤ 128 MiB 可一键「载入完整编辑」；> 128 MiB 极速查看 |

## 性能实测

> 2026-12-21 本机 Windows x64 实测，结果来自 `npm run bench` 与真实 Electron 窗口的 `npm run test:e2e`；磁盘缓存与机器状态会造成波动，以下为实测记录而非理论值。

| 场景 | 首屏 / 打开 | 索引 | 视口读取 / 滚动 | 搜索 |
|---|---|---|---|---|
| 256 MiB 日志（极速只读） | **17 ms**（80 行） | 556 ms（460 MiB/s） | 随机视口 p50 1.19 ms / p95 1.72 ms | 1.70 s，2,255,760 命中 |
| 1 GiB 日志（极速只读） | **15 ms**（80 行） | 1.73 s（593 MiB/s） | 随机视口 p50 1.02 ms / p95 1.40 ms | 5.80 s，9,023,040 命中（9,023,041 行） |
| 5 MiB 中文 TXT（完整编辑） | **29 ms** | — | 自动换行额外 54 ms | — |
| 40 MiB 中文 TXT（完整编辑） | **197 ms** | — | 自动换行额外 369 ms | — |
| 72 MiB 日志 · 真实窗口 · 165 Hz 屏 | 含等待 **358–374 ms** | 后台 148–237 ms（680,167 行） | 连续滚动 90 帧：均值 **6.06 ms**、p95 6.1–6.2 ms、最大 6.2 ms，**0 帧 > 8.3 ms** | 命中 680,166 |
| DOM 行数 | 极速模式 21–31 行（恒 ≤ 80） | — | 与文件总行数无关 | — |

川笺不强制解锁帧率，编辑器跟随显示器 VSync；通过「只渲染可见行 + 每帧常量工作量」把帧预算压到 240 Hz（4.17 ms）与 165 Hz（6.06 ms）以内。本机实测为 165 Hz 屏，240 Hz 实机尚未验证。

## 下载与安装

### 方式一：安装版（推荐）

1. 点击上方橙色 **「下载安装版」** 卡片，下载 `Chuanjian-Setup-1.0.2.exe`。
2. 双击运行，按向导选择安装位置：点「浏览...」选父目录（或直接输入路径），川笺会自动在末尾追加专属英文子目录 `chuanjian-editor`，例如选 `E:\` → `E:\chuanjian-editor`、选 `E:\Apps` → `E:\Apps\chuanjian-editor`；已包含该子目录时不会重复追加。确认后安装程序会生成桌面与开始菜单快捷方式。
3. 在 **「设为默认文本编辑器」** 页选择：
   - **设为默认文本编辑器（推荐）**：安装程序为 16 种常见文本格式登记打开方式；点「完成」后自动打开 Windows「设置 → 应用 → 默认应用 → 川笺」，在需要设为默认的格式（如 `.txt`、`.md`、`.json`）里选择「川笺」确认一次即可。Windows 10/11 不允许安装器绕过系统静默修改默认程序，这一步必须由你在系统界面点选。
   - **暂不设为默认（保持现有默认程序）**：不改现有默认程序，也不会打开设置页；川笺仍会出现在右键「打开方式」菜单里，之后可随时在系统「默认应用」中再设。
4. 若出现 Windows SmartScreen 提示：点「更多信息」→「仍要运行」。安装包未购买代码签名证书，属正常现象。
5. 卸载可在「设置 → 应用」或安装目录中的卸载程序完成；卸载会清理本软件登记的默认程序打开方式，但不会删除 `%APPDATA%\川笺` 里的个人设置与草稿。

### 方式二：绿色压缩包（免安装）

1. 点击上方绿色 **「下载压缩包」** 卡片，下载 `Chuanjian-1.0.2-Portable.7z`（需要 7-Zip / Bandizip / Windows 11 自带解压）。
2. 解压到任意文件夹，得到 `川笺-1.0.2-绿色版\` 目录。
3. 双击目录里的 `川笺.exe` 即用，不写注册表。

### 文件校验

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `Chuanjian-Setup-1.0.2.exe` | 82.6 MB | `8697da8fec24d8a84abda248bbb9f16a19ce32e77f4c30f0676c7ebae5880340` |
| `Chuanjian-1.0.2-Portable.7z` | 67.9 MB | `65612c7e43f6c50f1bd0c7aeb70138bd0c3be5ef5a1fd6db1c4593d2590f5abd` |

## 快捷键

| 操作 | 快捷键 |
|---|---|
| 新建 / 打开 / 保存 / 另存为 | `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` |
| 关闭标签 / 下一个标签 / 上一个标签 | `Ctrl+W` / `Ctrl+Tab` / `Ctrl+Shift+Tab` |
| 撤销 / 重做 / 剪切 / 复制 / 粘贴 / 全选 | `Ctrl+Z` / `Ctrl+Y` / `Ctrl+X` / `Ctrl+C` / `Ctrl+V` / `Ctrl+A` |
| 查找 / 替换 / 跳转到行 | `Ctrl+F` / `Ctrl+H` / `Ctrl+G` |
| 命令面板 / 快速打开 / 设置 / 快捷键表 | `Ctrl+Shift+P` / `Ctrl+P` / `Ctrl+,` / `F1` |
| 放大 / 缩小 / 重置字号 | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |
| 自动换行 / 预览 / 侧栏 / 专注模式 | `Alt+Z` / `Ctrl+E` / `Ctrl+B` / `Ctrl+Shift+F` |

## 更新历史

### V1.0.2 · 2026-12-22 · 安装时可选择设为默认文本编辑器

**新增：安装时选择默认文本编辑器**

- 安装向导新增「设为默认文本编辑器」页，两个单选项：**设为默认文本编辑器（推荐，默认选中）** 与 **暂不设为默认（保持现有默认程序）**。
- 选择设为默认：安装程序在当前用户下登记 `TXT / TEXT / LOG / MD / MARKDOWN / JSON / JSONC / CSV / TSV / XML / INI / CFG / CONF / TOML / YAML / YML` 共 16 种格式的打开方式；点「完成」后自动打开 Windows「应用 → 默认应用 → 川笺」页面，确认后双击文本文件即可用川笺打开。
- 选择暂不设为默认：不打开系统设置页；川笺仍会出现在右键「打开方式」与系统「默认应用」的川笺页面中。
- 卸载时清理本软件登记的 `RegisteredApplications`、`Capabilities`、ProgID、`Applications` 与各扩展 `OpenWithProgids` 条目，不影响其它应用与文件。
- 说明：受 Windows 10/11 默认应用保护机制限制，安装程序不能绕过系统静默改写默认程序，需在系统「默认应用」页面由用户确认一次；Windows 10 旧版本不支持直达参数时会打开默认应用总页。

**发行文件**

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `Chuanjian-Setup-1.0.2.exe` | 82.6 MB | `8697da8fec24d8a84abda248bbb9f16a19ce32e77f4c30f0676c7ebae5880340` |
| `Chuanjian-1.0.2-Portable.7z` | 67.9 MB | `65612c7e43f6c50f1bd0c7aeb70138bd0c3be5ef5a1fd6db1c4593d2590f5abd` |

### V1.0.1 · 2026-12-22 · 安装目录自动追加专属子目录

**新增：安装路径自动规范化**

- 安装向导新增「选择安装位置」页：点「浏览...」选择父目录后，输入框立刻显示完整最终安装路径——`E:\` → `E:\chuanjian-editor`，`E:\Apps` → `E:\Apps\chuanjian-editor`。
- 手动输入盘符根目录也会即时补全；若路径末尾已经带有 `chuanjian-editor`，不会重复套一层。
- 最终文件确实安装到 `<所选目录>\chuanjian-editor`，卸载与快捷方式同步指向该目录。
- 重做目录页排版：独立「安装位置」分组、简短说明、路径输入框、「浏览...」按钮与两行示例。

**发行文件**

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `Chuanjian-Setup-1.0.2.exe` | 82.6 MB | `8697da8fec24d8a84abda248bbb9f16a19ce32e77f4c30f0676c7ebae5880340` |
| `Chuanjian-1.0.2-Portable.7z` | 67.9 MB | `65612c7e43f6c50f1bd0c7aeb70138bd0c3be5ef5a1fd6db1c4593d2590f5abd` |

### V1.0.0 · 2026-12-22 · 首次发布

**首发能力**

- 双通道文本引擎：≤ 48 MiB 完整编辑；> 48 MiB 极速只读（≤ 128 MiB 可载入完整编辑，> 128 MiB 极速查看）。
- 自研虚拟编辑器：像素级自动换行、语法高亮、多步撤销、鼠标 / 键盘完整编辑、中文输入法输入层。
- 极速大文件：首屏 80 行立即显示、后台稀疏行索引（每 128 行检查点）、320 行视口预取块、流式查找与精确跳行。
- 六套主题（默认暖笺）+ 三族字体 + 字号 / 行高 / 字距 / 纸宽；专注模式与打字机模式。
- 查找替换（正则 / 全词 / 大小写 / 全部替换单步撤销）与 13 项文本工具。
- Markdown / HTML（沙箱）/ TXT / JSON / JSONC / CSV / TSV 预览，Markdown 与 TXT 大纲。
- 八种编码自动探测、CRLF/LF 保真、原子保存、草稿自动恢复、会话恢复、外部修改提醒、最近文件、命令面板、快速打开。
- NSIS 安装版与免安装绿色压缩包双形态发布。

**发布前验收与打磨**

- 修复 `encoding.cjs` 映射表键名语法错误（会导致启动即崩），纳入单元测试。
- 修复 `VirtualLayout.applyEdit` 未平移后续视觉行行号的问题，补充一致性单测。
- 修复非欢迎态编辑区只占半屏的布局问题，新增编辑区高度自动化断言。
- 修复未命名文档首次保存未登记会话表，导致外部修改轮询失效的问题。
- 修复极速模式滚到文末反复请求同一块、快速拖动闪出旧块的问题；视口块从 96 行提升到 320 行并增加预取，连续滚动实测 0 帧超过 8.3 ms。
- 单元测试 12/12、端到端 48/48、打包产物冒烟全部通过。

## 从源码运行

```powershell
npm install
npm run build        # 构建渲染进程到 dist/
npm start            # 以生产构建启动
npm run dev          # 开发模式：Vite 热更新 + Electron
npm test             # 单元测试 12 项
npm run test:e2e     # 真实 Electron 窗口端到端 48 项（截图输出到 tests/artifacts/）
npm run bench        # 性能基准：5/40 MiB 完整通道 + 256 MiB/1 GiB 极速通道
npm run dist         # 打包 NSIS 安装包与免安装目录到 release/
node scripts/readme/render-assets.cjs   # 重新生成 README 顶部展示图与下载卡片
```

环境：Windows 10 1809+ / 11 x64、Node.js 22+。主要依赖：Electron 37、Vite 7、TypeScript 5、markdown-it 14、iconv-lite 0.6。首次安装 Electron 较慢时可设置 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`；打包工具下载慢时可设置 `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`。

## 文档地图

**入口：[docs/00_总控索引.md](docs/00_总控索引.md)** —— 30 秒全局认识、推荐阅读顺序、模块注册表（改哪里看哪篇）、全局不变量、标准变更流程。

| 篇章 | 文档 |
|---|---|
| 产品 | [产品定位与命名](docs/01_产品篇/01_产品定位与命名.md) · [功能地图与取舍](docs/01_产品篇/02_功能地图与取舍.md) |
| UI | [设计语言与主题](docs/02_UI篇/01_设计语言与主题.md) · [窗口布局与组件](docs/02_UI篇/02_窗口布局与组件.md) · [交互与动效规范](docs/02_UI篇/03_交互与动效规范.md) |
| 功能 | [文件与会话](docs/03_功能篇/01_文件与会话.md) · [文本编辑与大文件引擎](docs/03_功能篇/02_文本编辑与大文件引擎.md) · [查找替换与文本工具](docs/03_功能篇/03_查找替换与文本工具.md) · [预览与大纲](docs/03_功能篇/04_预览与大纲.md) · [主题排版与专注](docs/03_功能篇/05_主题排版与专注.md) · [命令面板与快捷键](docs/03_功能篇/06_命令面板与快捷键.md) |
| 技术 | [技术选型与语言](docs/04_技术篇/01_技术选型与语言.md) · [系统架构与数据流](docs/04_技术篇/02_系统架构与数据流.md) · [数据模型与IPC协议](docs/04_技术篇/03_数据模型与IPC协议.md) · [性能工程规范](docs/04_技术篇/04_性能工程规范.md) · [编码与文本处理](docs/04_技术篇/05_编码与文本处理.md) |
| 质量 | [测试验收与基准](docs/05_质量篇/01_测试验收与基准.md) · [维护升级手册](docs/05_质量篇/02_维护升级手册.md) · [用户操作手册](docs/05_质量篇/03_用户操作手册.md) |

**给 AI 的最短路径**：读 `docs/00_总控索引.md` → 在「模块注册表」定位模块 → 读关联文档 → 打开对应源码 → 遵守「全局不变量」→ 改完跑 `npm test` / `npm run build` / `npm run test:e2e` → 把新实测追加到测试文档。README 由 `scripts/readme/README.template.md` 生成，升级版本时改版本号、更新 `release/` 产物，再执行 `node scripts/readme/render-assets.cjs` 与 `node scripts/readme/render-readme.cjs --platform github|gitee`。

## 已知限制

- 极速模式（> 48 MiB）为只读；≤ 128 MiB 可一键「载入完整编辑」，> 128 MiB 仅极速查看。
- 完整编辑通道在文档超过 30 万行或 1200 万字符时自动关闭自动换行与实时预览以保持流畅。
- 预览中的外部图片不加载（占位显示），链接不跳转；Markdown 不渲染原始 HTML，HTML 预览脚本被沙箱禁用。
- 暂无多光标、代码折叠、插件系统；v1 仅提供 Windows x64 安装包。
- 240 Hz 显示器未实机验证；程序跟随 VSync，已按 240 Hz 帧预算设计并在 165 Hz 屏实测。
- 安装包未签名；中文输入法组合输入、关闭确认弹窗、重启后会话恢复、外部修改提示等手工验收点清单见 [测试验收与基准](docs/05_质量篇/01_测试验收与基准.md)。
- Windows 10/11 不允许安装器静默修改默认程序：安装时可选择「设为默认文本编辑器」，点「完成」后自动打开系统「默认应用 → 川笺」页面，仍需你手动确认一次；Windows 10 旧版本可能只打开「默认应用」总页。

## 开源协议

[MIT License](LICENSE) © 2026 azs_A / Chuanjian Contributors

<p align="center"><sub>川笺 · 万卷如川，落笔从容</sub></p>