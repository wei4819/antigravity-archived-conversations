# Active Plan — Antigravity 归档对话管理插件 (`archived-conversations`)

## 当前目标
以 Antigravity 官方 **UI Sidecar**（`sidecar.json` + 内置 `sidecar_sdk` + `/preload.js`）形态交付零依赖归档对话管理插件，管理界面仅在 Antigravity 原生侧边面板（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`）内拉起，100% 调用原生 `product.v1.ConversationService`。

## 当前进度
- [x] 新建原生 UI Sidecar（`sidecars/panel/sidecar.json`、`main.mjs`、`routes.mjs`），所有业务接口采用 `POST` 强制经由 `SidecarApp` 校验 `X-Sidecar-Token`
- [x] 改造前端 `web/index.html`、`web/app.css`、`web/app.js` 接入 `/preload.js`，自动同步 Antigravity 宿主主题变量与当前活动对话 ID，支持点击对话标题通过 `window.sidecar.ui.toggleConversation` 直达对话
- [x] 移除独立外部浏览器服务（`lib/web-server.mjs` 与 `bin/cli.mjs serve`），保留配套原生 CLI
- [x] 通过 `npm run verify`（静态清单/Sidecar/零依赖检查 + 语法检查 + 14/14 单元测试，含真实 `SidecarApp + Response` HTTP 集成回归测试）
- [x] 修复 `sidecar process failed: exit status 1`：`app.page('/')` 必须返回 `sidecar_sdk` 的 `Response` 实例（普通对象会被 `SidecarApp` 传给 `res.end()` 抛出 `ERR_INVALID_ARG_TYPE` 导致进程退出），并移除可能拦截宿主代理脚本的 `script-src` 响应头，改为 `index.html` 内置 `<meta http-equiv="Content-Security-Policy" content="frame-src 'none'; child-src 'none'; object-src 'none'">`
- [x] 修复 Sidecar 面板打开后空白无内容：与官方 `swarm_board` 对齐，将前端从 `<script type="module">` + ES `import '/grouping.mjs'` 改为经典非 module 脚本（`<script src="/grouping.js">` + `<script src="/app.js">`），增加首屏可见加载骨架、运行时错误可视化兜底及无敏感信息请求日志
- [x] 修复项目名读取问题并调整默认分类：通过官方 `agentapi get-conversation-metadata` 自动解码工作区 URI 解析真实项目目录名（按 `projectId` 缓存）
- [x] 完成交互重构并验证通过（17/17 单元测试）：
  - 新增「未归档」默认标签页（仅支持勾选后批量原生归档，无删除入口，与 Antigravity 原生 `archived` 状态完全同源同步）
  - 去掉所有单行操作按钮（统一由勾选 + 顶部操作栏执行）与「命名项目」入口/弹窗/路由
  - 「按项目」与「按时间（按天）」分组全部默认折叠；按项目模式下隐藏单行项目提示与时间提示
  - 「按时间」统一读取最后会话时间（`state.updateTime ?? metadata.createTime`）精确到天分组，点击「按时间」弹出紧凑图形日历（支持全部日期、单日、连续多日、近 7/30 天、按月、按年选择，默认关闭且显示全部日期）
- [x] 同步至全局插件目录 `%USERPROFILE%\.gemini\config\plugins\archived-conversations\`

## 使用入口
- 对话内一键打开/切换面板：`[归档对话](sidecar://archived-conversations/panel/)`
- Antigravity 侧边面板顶部 `+` 菜单 → **归档对话**
