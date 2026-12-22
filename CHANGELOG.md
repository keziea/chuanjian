# 更新日志 · CHANGELOG

> 每个版本在此追加，不删除历史；README 的「更新历史」同步展示最近版本。

## V1.0.2 · 2026-12-22 · 安装时可选择设为默认文本编辑器

### 新增

- 安装向导新增自定义「设为默认文本编辑器」页（`build/installer.nsh`，位于选择安装位置页之后）：两个单选项「设为默认文本编辑器（推荐，默认选中）」与「暂不设为默认（保持现有默认程序）」，布局与原有目录页一致，互斥切换正常。
- 选择设为默认时，安装程序在 `HKCU` 登记默认程序能力：`RegisteredApplications\Chuanjian` → `Software\Chuanjian\Capabilities`（ApplicationName=川笺、说明、图标、`FileAssociations`），并注册 ProgID `Chuanjian.Editor`（`川笺 文本文档`、图标、`shell\open\command`）与 `Applications\川笺.exe`；为 16 种常见文本格式写入 `OpenWithProgids`：`.txt .text .log .md .markdown .json .jsonc .csv .tsv .xml .ini .cfg .conf .toml .yaml .yml`。
- 点「完成」退出向导时（`.onGUIEnd`），若用户选择了设为默认，自动打开 `ms-settings:defaultapps?registeredAppUser=Chuanjian`，Windows 11 实测直达「应用 → 默认应用 → 川笺」页面；用户在该页确认一次后，双击文本文件即默认用川笺打开。
- 选择「暂不设为默认」时不打开系统设置页；川笺仍出现在右键「打开方式」和系统默认应用页中，可随时再设。
- 卸载时（`customUnInstall`）清理 `RegisteredApplications` 的 `Chuanjian` 值、`Software\Chuanjian`、ProgID、`Applications\川笺.exe` 以及各扩展 `OpenWithProgids` 中自己的值，只删自身条目，不影响其它应用与用户文件关联。
- 说明：Windows 10/11 的默认应用保护机制不允许安装器绕过系统界面静默改默认程序，因此采用「安装器登记能力 + 完成时打开川笺专属默认应用页 + 用户确认一次」的官方方案；Windows 10 旧版本不支持直达参数时落在默认应用总页。
- 文件关联统一写入当前用户 `HKCU`（文件打开方式与默认程序本就按用户维度生效），「仅为我安装」与「为所有人安装」两种模式均可用，无需提权写 HKLM，也不影响同机其他用户。

### 验证

- 真实 GUI 向导：第一页安装模式 → 目录页 → 新页「设为默认文本编辑器」；默认选中「设为默认」，鼠标/消息切换两枚单选互斥正常，页面文字与按钮无重叠。
- 选择「设为默认」完成安装：文件安装到 `%LOCALAPPDATA%\Programs\chuanjian-editor`；`HKCU\Software\Chuanjian\Capabilities\FileAssociations` 实测 16 项；ProgID 命令为 `"<安装目录>\川笺.exe" "%1"`；`RegisteredApplications\Chuanjian` 写入成功。
- 点「完成」后系统设置自动打开到「应用 → 默认应用 → 川笺」，页面列出 `.cfg/.conf/.csv/.ini/.json/.jsonc/...` 等格式，无既有处理程序的 `.cfg/.conf/.json` 已显示为川笺。
- 用安装后的 `川笺.exe "<txt 路径>"` 启动（与注册表打开命令一致），川笺窗口成功打开该 TXT 并显示内容。
- 静默卸载 `/S /currentuser` 后：安装目录删除；`HKCU\Software\RegisteredApplications\Chuanjian`、`HKCU\Software\Chuanjian`、`HKCU\Software\Classes\Chuanjian.Editor`、`HKCU\Software\Classes\Applications\川笺.exe` 全部清理；`.txt/.md` 的 `OpenWithProgids` 仅保留其它应用的值，川笺条目已删除；卸载登记项消失。
- 构建过程中修正：`.onGUIEnd` 不引用在 `multiUser.nsh` 之后才声明的 `$installMode`（避免 makensis warning 6000），且不依赖未加入插件目录的 `StdUtils::ExecShellAsUser`，改用 `ExecShell "open"` 打开 `ms-settings:` URI。

### 发行文件

| 文件 | 形态 | 大小 |
|---|---|---|
| `Chuanjian-Setup-1.0.2.exe` | NSIS 安装版（目录自动追加 `chuanjian-editor` 子目录、可选设为默认文本编辑器、桌面与开始菜单快捷方式） | 82.6 MB |
| `Chuanjian-1.0.2-Portable.7z` | 绿色免安装版（顶层目录 `川笺-1.0.2-绿色版/`） | 67.9 MB |

## V1.0.1 · 2026-12-22 · 安装目录自动追加专属子目录

### 新增

- 安装向导新增自定义「选择安装位置」页（`build/installer.nsh`，子目录名 `chuanjian-editor`）：点「浏览...」选择父目录后，输入框立即显示完整最终安装路径，例如选 `E:\` → `E:\chuanjian-editor`、选 `E:\Apps` → `E:\Apps\chuanjian-editor`。
- 手动输入盘符根目录（如 `E:\`）时即时规范化补全；路径末尾已含 `chuanjian-editor` 时不重复追加；离开目录页与安装开始前再次兜底规范化。
- 最终应用文件确实安装到 `<所选目录>\chuanjian-editor`，快捷方式与卸载程序均指向该目录。
- 目录页排版重做：独立「安装位置」分组、简短说明、「浏览...」按钮与两行示例，布局不重叠、不裁切。

### 验证

- 真实 GUI 向导验证：默认初始路径 `C:\Users\miracle\AppData\Local\Programs\chuanjian-editor` 无重复套层；通过「浏览...」选磁盘根目录后输入框即时显示 `D:\chuanjian-editor`，完成安装后 24 个文件（约 254.4 MB）位于 `D:\chuanjian-editor\`；安装后的 `川笺.exe` 启动冒烟通过；静默卸载后安装目录与桌面快捷方式清理干净。
- 已知边界：无人值守的 `/S /D=` 静默安装不经过向导页面，按 `/D=` 指定路径原样安装，不自动追加子目录。

### 发行文件

| 文件 | 形态 | 大小 |
|---|---|---|
| `Chuanjian-Setup-1.0.1.exe` | NSIS 安装版（目录自动追加 `chuanjian-editor` 子目录、桌面与开始菜单快捷方式） | 82.6 MB |
| `Chuanjian-1.0.1-Portable.7z` | 绿色免安装版（顶层目录 `川笺-1.0.1-绿色版/`） | 75.4 MB |

## V1.0.0 · 2026-12-22 · 首次发布

### 新增

- 双通道文本引擎：≤ 48 MiB 完整编辑；> 48 MiB 极速只读（≤ 128 MiB 可一键「载入完整编辑」，> 128 MiB 仅极速查看）。
- 自研虚拟编辑器：像素级自动换行、语法高亮、500 步撤销、鼠标与键盘完整编辑、中文输入法输入层。
- 极速大文件：首屏 80 行立即显示、后台稀疏行索引（每 128 行检查点）、320 行视口预取块、流式查找与精确跳行。
- 六套主题（默认暖笺）、宋体 / 黑体 / 等宽三族字体、字号 / 行高 / 字距 / 纸宽；专注模式与打字机模式。
- 查找替换（正则 / 全词 / 大小写 / 全部替换单步撤销）与 13 项文本工具。
- Markdown / HTML（沙箱）/ TXT / JSON / JSONC / CSV / TSV 预览，Markdown 与 TXT 大纲。
- 八种编码自动探测、CRLF/LF 保真、原子保存、草稿自动恢复、会话恢复、外部修改提醒、最近文件、命令面板、快速打开。
- NSIS 安装版与免安装绿色压缩包双形态发布。

### 修复与打磨（发布前验收）

- 修复 `encoding.cjs` 映射表键名语法错误（会导致启动即崩），纳入单元测试。
- 修复 `VirtualLayout.applyEdit` 未平移后续视觉行行号的问题，补充一致性单测。
- 修复非欢迎态编辑区只占半屏的布局问题，新增编辑区高度自动化断言。
- 修复未命名文档首次保存未登记会话表，导致外部修改轮询失效的问题。
- 修复极速模式滚到文末反复请求同一块、快速拖动闪出旧块的问题；视口块从 96 行提升到 320 行并增加预取，连续滚动实测 0 帧超过 8.3 ms。
- 单元测试 12/12、端到端 48/48、打包产物冒烟全部通过。

### 发行文件

| 文件 | 形态 | 大小 |
|---|---|---|
| `Chuanjian-Setup-1.0.0.exe` | NSIS 安装版（可选目录、桌面与开始菜单快捷方式） | 82.6 MB |
| `Chuanjian-1.0.0-Portable.7z` | 绿色免安装版（顶层目录 `川笺-1.0.0-绿色版/`） | 75.4 MB |