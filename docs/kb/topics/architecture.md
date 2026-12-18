# Antigravity 归档对话管理插件架构设计（原生 UI Sidecar 定稿）

## 架构决策

经实机验证：
- Antigravity `mcp_config.json` MCP Server 子进程不继承 `ANTIGRAVITY_LS_ADDRESS` / `ANTIGRAVITY_CSRF_TOKEN`；
- Antigravity 官方 **UI Sidecar**（`sidecars/panel/sidecar.json` + 内置 `sidecar_sdk` + `/preload.js`）由宿主自动拉起并原生注入 `ANTIGRAVITY_LS_ADDRESS`、`ANTIGRAVITY_CSRF_TOKEN`、`ANTIGRAVITY_SIDECAR_WEB_PORT` 与 `ANTIGRAVITY_SIDECAR_UI_TOKEN`，界面通过 `SIDECAR_UI_ENTRYPOINT_AUX_PANE` 仅在 Antigravity 桌面端侧边面板中打开，不弹出外部浏览器。

## 模块划分

1. `sidecars/panel/sidecar.json`：声明 `has_web_ui: true` 与 `SIDECAR_UI_ENTRYPOINT_AUX_PANE`（标题“归档对话”）。
2. `sidecars/panel/main.mjs` & `routes.mjs`：通过官方 `sidecar_sdk` (`SidecarApp`) 挂载前端资源与全部 `POST /api/*` 路由（全量校验 `X-Sidecar-Token`），绝不向前端暴露 LS 凭据。
3. `web/index.html`, `web/app.css`, `web/app.js`：引入 `/preload.js`，自动同步 Antigravity 宿主主题变量（`--background`、`--foreground`、`--card`、`--primary` 等），支持点击对话标题通过 `window.sidecar.ui.toggleConversation` 直接在 Antigravity 中打开对话。
4. `lib/conversation-client.mjs`、`lib/manager.mjs`、`lib/grouping.mjs` & `bin/cli.mjs`：零依赖核心逻辑与配套 CLI，与 UI Sidecar 共享同一份 `${PLUGIN_DATA}` 回收站存储。
