# 归档对话管理（Antigravity 原生 UI Sidecar 插件）

参考 `dsh-archived-conversations` 构建的 Antigravity 零依赖原生插件（`archived-conversations`）。采用 Antigravity 官方 **UI Sidecar（`sidecar.json` + `sidecar_sdk` + `SIDECAR_UI_ENTRYPOINT_AUX_PANE`）** 架构：

- **纯 Antigravity 内嵌图形界面**：入口直接出现在 Antigravity 对话面板的 **`+` 菜单 → 归档对话** 以及对话内一键胶囊 `[归档对话](sidecar://archived-conversations/panel/)`，仅在 Antigravity 桌面端侧边栏内渲染，不启动外部浏览器。
- **100% 原生接口**：Sidecar 由 Antigravity 宿主自动拉起并注入 `ANTIGRAVITY_LS_ADDRESS` 与 `ANTIGRAVITY_CSRF_TOKEN`，全部列表、取消归档与永久清理均调用官方 **`product.v1.ConversationService`**，绝不读写任何私有数据库或 `.pb` 内部文件。
- **零外部 npm 依赖**：直接复用 Antigravity 内置 `sidecar_sdk` 与 `/preload.js`（自动同步宿主深浅色主题变量与 `X-Sidecar-Token` 安全鉴权）。

## 功能

- **三标签视图（默认停留「未归档」）**：切换 **未归档 N**、**已归档 N** 与 **回收站 N**，支持按标题、摘要、项目名称或对话 ID 实时筛选。
- **按项目 / 按时间（按天）分组（全部默认折叠）**：
  - **按项目**（默认）：按原生 `metadata.projectId` 分组（`outside-of-project` 归入“未分组”），通过官方 `agentapi get-conversation-metadata` 自动解析真实工作区文件夹名并按 `projectId` 缓存；项目视图下隐藏单行项目提示与时间提示，聚焦会话标题与勾选。
  - **按时间**：统一读取会话的最后会话时间（`state.updateTime ?? metadata.createTime`）按天（`YYYY年M月D日`）倒序分组；默认关闭日历弹窗并显示全部日期会话，点击 **按时间** 弹出紧凑图形日历选择器（左侧快捷预设 `全部日期 / 今天 / 昨天 / 近 7 天 / 近 30 天 / 本月 / 上月 / 今年 / 自定义`，右侧双月联动日历支持单日、连续多日、按月、按年选择，窄侧栏自动适配单月）。
- **点击标题直达对话**：通过 Antigravity Sidecar `/preload.js` 的 `window.sidecar.ui.toggleConversation`，点击对话标题可直接在 Antigravity 内打开查看。
- **统一勾选 + 顶部操作栏（无单行操作按钮）**：
  - 行复选框、分组复选框（折叠状态同样可整组勾选）与全选。
  - **未归档**：仅提供 **归档所选**（调用原生 `UpdateConversation` 设 `archived: true`，与 Antigravity 原生归档完全同源同步），不提供删除或移入回收站。
  - **已归档**：提供 **取消归档**（原生 `UpdateConversation` 设 `archived: false`）、**移入回收站**（弹出确认框，保留原生 `archived: true` 且不修改用户 `annotations.tags`）。
  - **回收站**：提供 **还原**、**永久清理**（必须勾选确认项后调用原生 `DeleteConversation`）。
- **活跃与当前对话保护 + 自动对账**：实时同步当前活动对话 ID 并保护运行中/取消中对话不被移入回收站或永久清理；每次读取自动与原生状态对账。
- **配套 CLI**：保留零依赖 `bin/cli.mjs`（`list` / `archive` / `unarchive` / `trash` / `restore` / `purge --confirm`），支持 `--tab unarchived|archived|trash|all` 与 `--from / --to` 日期范围筛选，与 Sidecar 面板共享同一份 `${PLUGIN_DATA}` 状态。

## 目录结构

```text
对话归档-antigravity/
├── plugin.json                         Antigravity 插件清单
├── assets/logo.svg                     插件图标（128×128 SVG）
├── sidecars/panel/
│   ├── sidecar.json                    UI Sidecar 声明（SIDECAR_UI_ENTRYPOINT_AUX_PANE）
│   ├── main.mjs                        SidecarApp 入口（接入内置 sidecar_sdk）
│   └── routes.mjs                      页面与 POST API 路由（全量校验 X-Sidecar-Token）
├── web/
│   ├── index.html                      加载 /preload.js 与原生 <dialog> 骨架
│   ├── app.css                         对接 Antigravity 宿主主题变量 + 容器查询
│   └── app.js                          交互逻辑（零外部依赖经典脚本）
├── lib/
│   ├── conversation-client.mjs         Antigravity 原生 product.v1.ConversationService 客户端
│   ├── manager.mjs                     串行队列、原子回收站索引、自动对账与批量操作
│   └── grouping.mjs                    按时间/按项目分组与筛选
├── bin/
│   └── cli.mjs                         配套原生 CLI
├── skills/archived-conversations/
│   └── SKILL.md                        指导 Agent 在对话中提供 sidecar:// 快捷入口与 CLI 用法
├── scripts/verify.mjs                  静态清单、Sidecar、零依赖、图标与文档校验
└── test/                               客户端、管理器、分组、CLI 与 Sidecar 路由单元测试
```

## 安装与打开

零外部依赖（仅需 Node.js `>= 20.11.0`），无需 `npm install` 或构建。将本目录复制到：

- Windows：`%USERPROFILE%\.gemini\config\plugins\archived-conversations\`
- macOS / Linux：`~/.gemini/config/plugins/archived-conversations/`

安装后：
1. 在 Antigravity 对话右上角 **`+` 菜单** 中直接点击 **归档对话**；或
2. 在对话中点击 `[归档对话](sidecar://archived-conversations/panel/)` 胶囊即可打开/切换面板。

## 验证

```sh
npm test        # 运行全部 node:test 单元测试
npm run verify  # 静态清单/Sidecar/零依赖检查 + 语法检查 + 全部单元测试
```
