# QuickLauncher — 快捷桌面启动器

全局快捷键唤起的插件化工具面板（类 uTools），Windows 优先。

![tech](https://img.shields.io/badge/Electron-38-47848F) ![vue](https://img.shields.io/badge/Vue-3-42B883) ![ts](https://img.shields.io/badge/TypeScript-strict-3178C6)

## 功能

- **全局快捷键唤起**（默认 `Ctrl+Shift+Space`，设置中可改，也可解绑为"只用托盘"），失焦/Esc 自动隐藏（失焦行为可在设置里调；弹窗/菜单打开期间不会收起），托盘常驻
- **插件快捷启动键**：给常用插件各挂一个全局键，按下直接打开（外部程序型直接启动），不用先唤起面板；与唤起键/其他插件冲突会指出是谁占了键
- **窗口管理**：面板可拖动/8 向缩放（位置尺寸记忆）、可置顶钉住（点击外部不收起）、插件可**分离为独立窗口**（状态保留、任务栏快速切换）
- **插件页外框**：进插件自动伸展到适合阅读的尺寸并可继续拉伸，顶栏一键回主界面 / 甩到独立窗口 / 关闭，退出还原主页尺寸
- **搜索 + 已固定网格 + 全部应用**，键盘 ↑↓ 选择、Enter 打开
- **内联结果**：插件声明 `features: ["inline"]` 后可"输入即得"——敲 `2+3` 面板首行直接出 `5`，回车复制，不用打开插件
- **搜索贡献**：插件可把内部条目（如手册章节）注册给面板，搜「linux」直接出《Linux 命令手册》，回车直达；每本手册还能自定义匹配词
- **关键词通配/正则匹配**：`*`/`?` 通配与 `re:` 正则，让任意英文输入命中翻译类应用
- **内置应用自设计**：web 技术开发的插件（每插件独立渲染进程，互不干扰）
- **外部程序集成**：一个 manifest 即可把任意 exe / 文件夹 / 网址接入面板；启动命令可在面板中改
- **内置 AI 助手**：自带对话应用，接任意 OpenAI 兼容端点（DeepSeek / 通义 / Kimi / OpenAI / 本机 Ollama），流式输出、可随时停止、多会话；**文件可直接拖进来**（文本/代码/日志/PDF/docx/图片），超长对话自动按 token 预算裁剪并压缩成摘要；密钥由系统加密存在本机，插件页拿不到明文
- **分组设置的侧栏**：快捷键 / 面板 / AI / 应用 / 关于分开，找一项不用一路滚
- **自定义外部应用**（设置 → 外部应用）：不用写 manifest，填个命令或从开始菜单/桌面一键导入即可接入；图标自动从程序或网站提取，也能自己选图
- **右键应用**：详情（权限/目录/命令）、编辑启动命令、清除插件数据、**用 AI 询问**（把该应用的信息作为上下文带进 AI）
- **插件权限模型**：storage / clipboard / notify / shell / docs / search / net / ai 按需声明，网关逐调用校验；`net` 还有 manifest `hosts` 域白名单；模型调用通道仅内置插件可调（`internalOnly`），第三方插件不能偷偷花额度
- **插件可被 AI 调用**：插件声明 `ai/tools.json`（工具 + JSON Schema 参数 + 风险等级）与 `ai/SKILL.md`（用法说明，按需读取）后，工具可交给 AI 使用；**默认全部关闭**，在 设置 → AI → AI 工具 里按插件授权，撤销立即生效；支持的插件图标右上角有 AI 徽标
- **工具调用真有闸门**：模型发起的每次调用都走同一条流水——参数按 schema 校验、`read` 放行、`write` 每次确认（可记住）、`dangerous` 每次都问且不可记住；确认框可 Esc 拒绝、60 秒不点按拒绝；任何失败（未就绪 / 超时 / 插件报错 / 用户拒绝）都以错误结果回给模型，不留白屏；一轮最多 4 个工具轮次、8 次调用；每次调用（含被拒）都记进 `userData/ai/audit.jsonl`，有据可查
- **7 个内置工具**：搜索应用与插件、打开应用、读写剪贴板、搜文档库、读文档、读插件技能说明——不装任何插件也能"读剪贴板里的地址 → 打开翻译应用"
- **接 MCP server**：插件声明 `ai/mcp.json` 即可把现成的 MCP 能力接进对话（文件系统、数据库、GitHub…）。**默认一条命令都不执行**：你得在 设置 → AI → MCP 服务 里看清完整 argv 再点允许；允许绑定到命令指纹，插件改了任何参数都要重新确认；命令不经 shell、进程崩溃 3 次自动停用、退出时连同子进程一起收掉
- 插件数据按插件 id 强制隔离；单个插件崩溃不影响主面板与其他插件
- 插件可接收面板搜索词（`appapi.onQuery`），实现"输入即动作"
- **本地手册库**：内置 TypeScript / Linux 命令中文手册，可按需启用/停用、全文搜索；支持导入自己的 Markdown 文档

## 内置示例插件

| 插件 | 演示能力 |
|---|---|
| 剪贴板历史 | storage + clipboard + notify，轮询监听剪贴板 |
| 计算器 | 纯 UI 插件 + 键盘操作（自写表达式解析器，不用 eval）；声明 `calculate` 工具，可被 AI 调用做精确算术 |
| 快速翻译 | webview 内嵌官方翻译页（Google/DeepL/必应/百度）+ 自定义翻译源 + `re:` 正则命中英文输入 |
| 程序员手册 | 构建期打包的手册包（`manual.json`）+ 启用开关 + 全文搜索 + `appapi.docs` 自定义文档导入 |
| 记事本 | external 型：manifest 直接集成 Windows 记事本 |
| AI 助手 | 内置 AI 对话：流式回答、多会话、模型切换、停止、附件（文件/图片）、面板条目上下文；密钥只在主进程（`ai` 权限 + `internalOnly` 通道） |

## 安装第三方插件

- 面板 → 全部应用 → "从目录安装 / 从 ZIP 安装"
- 或手动把含 `plugin.json` 的目录放入 `%APPDATA%/quick-launcher/plugins/installed/`，放进去即生效（目录监听，无需重启）
- 设置 → 插件管理：启用/停用/卸载/打开目录

## 快速开始

```bash
pnpm install
pnpm dev        # 构建内置插件并启动开发模式
```

首次运行后程序进入托盘（右上角图标），按 `Ctrl+Shift+Space` 唤起面板（设置里可改；清除绑定后改用托盘菜单）。

## 常用命令

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 开发模式（主面板热更新；插件默认走构建产物） |
| `pnpm dev:plugin <name>` | 单个插件走 vite dev server（HMR），改插件代码即时生效 |
| `pnpm typecheck` | main/preload/renderer 三端类型检查 |
| `pnpm test` | 单元测试（校验器、内联归一化、存储分片、视图 LRU） |
| `pnpm smoke` | CDP 功能冒烟测试（需先另起 `npx electron . --remote-debugging-port=9222`） |
| `pnpm snapshots` | 界面快照：逐屏截图存 `docs/snapshots/`（同样需先另起上述命令，仅 Windows） |
| `pnpm dist` | 打包 Windows 安装包 → `release/<version>/` |
| `pnpm icons` | 重新生成应用/托盘图标 |

## 文档

- [架构说明](docs/architecture.md) — 进程模型、隔离机制、插件协议
- [界面快照](docs/ui-snapshot.md) — 每个界面长什么样、哪些是不能动的设计约定
- [插件开发指南](docs/plugin-dev-guide.md) — 5 分钟写一个插件
- [功能开发记录](docs/DEVLOG.md) — 每个迭代做了什么、为什么、验证到什么程度
- [迭代路线](docs/ROADMAP.md) — 版本规划与验收标准
- [AI 开发规范](CLAUDE.md) — AI 协作守则：架构铁律、代码规范、已知坑
- 插件开发 Skill（AI 用）：`skills/quicklauncher-plugin-dev/`，含脚手架脚本：
  `node skills/quicklauncher-plugin-dev/scripts/scaffold.mjs <目录名> --name "显示名" [--ai]`

## 目录结构

```
src/main/        主进程：窗口/托盘/快捷键/插件管理/API 网关/存储
src/preload/     两座桥：panel.ts(面板) plugin.ts(插件 window.appapi)
src/renderer/    主面板 UI（Vue3 + Pinia + Naive UI）
plugins/         内置插件（workspace 子包，独立构建）
scripts/         图标生成 / 打包插件收集 / 冒烟测试 / 界面快照
docs/            架构、开发记录、路线图、插件开发指南、界面快照
skills/          插件开发 skill（AI 助手用，含脚手架脚本）
```

## 后续路线

插件市场（在线列表/下载）· 更多内置应用（翻译/截图/OCR）· 拼音搜索 · 自动更新
