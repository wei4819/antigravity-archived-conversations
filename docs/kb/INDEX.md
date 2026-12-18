# 资料与交付物索引

| 路径 | 用途 | 状态 | 核验日期 | 依据 |
| --- | --- | --- | --- | --- |
| `plugin.json` | Antigravity 插件清单（`archived-conversations`） | 已核验 | 2026-12-18 | `scripts/verify.mjs` |
| `sidecars/panel/sidecar.json` | Antigravity 原生 UI Sidecar 清单（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`） | 已核验 | 2026-12-18 | `GetSidecars` 实机 `SIDECAR_STATUS_RUNNING` |
| `sidecars/panel/main.mjs` & `routes.mjs` | `sidecar_sdk` 入口与全量 `POST` 鉴权路由 | 已核验 | 2026-12-18 | `test/sidecar-routes.test.mjs` + `GetSidecars` 实机运行无报错 |
| `web/index.html`, `web/app.css`, `web/app.js` | 对接 `/preload.js` 与 Antigravity 原生主题变量的零依赖前端 | 已核验 | 2026-12-18 | `scripts/verify.mjs` + `node --check` |
| `lib/conversation-client.mjs` | Antigravity 原生 `product.v1.ConversationService` 客户端 | 已核验 | 2026-12-18 | `test/conversation-client.test.mjs` |
| `lib/manager.mjs` | 串行队列、原子回收站索引、自动对账与批量操作 | 已核验 | 2026-12-18 | `test/manager.test.mjs` |
| `lib/grouping.mjs` | 按天/按项目分组与日期范围筛选（Sidecar 与 CLI 共用） | 已核验 | 2026-12-18 | `test/grouping.test.mjs` |
| `bin/cli.mjs` | 配套零依赖原生 CLI | 已核验 | 2026-12-18 | `test/cli.test.mjs` |
| `skills/archived-conversations/SKILL.md` | 插件技能说明（`sidecar://` 面板入口与 CLI 确认门禁） | 已核验 | 2026-12-18 | `scripts/verify.mjs` |
| `scripts/verify.mjs` | 静态规范与安全检查 | 已核验 | 2026-12-18 | `npm run verify` 全绿（17/17） |
| `README.md` | 插件安装、UI Sidecar 入口与安全说明 | 已核验 | 2026-12-18 | `scripts/verify.mjs` |
| `docs/kb/ACTIVE.md` & `topics/architecture.md` | 最终架构与交付记录 | 现行 | 2026-12-18 | 同步更新 |
