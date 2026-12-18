/**
 * 静态分发与规范校验脚本：检查 plugin.json、sidecar.json、零依赖约束、logo.svg、
 * SKILL.md、Sidecar/CLI 核心文件以及 README.md。
 */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => fs.readFile(path.join(root, relative), 'utf8')
const stat = relative => fs.stat(path.join(root, relative))
const exists = async relative => {
  try {
    await stat(relative)
    return true
  } catch {
    return false
  }
}

// 1. package.json 零依赖检查
const pkg = JSON.parse(await read('package.json'))
assert.equal(pkg.type, 'module')
assert.equal(pkg.dependencies, undefined, '插件不应包含运行时外部 npm 依赖')

// 2. plugin.json 严格字段校验
const ALLOWED_PLUGIN_FIELDS = new Set([
  'name',
  'displayName',
  'description',
  'version',
  'logo',
  'suggestedPrompts',
  'author',
  'homepage',
  'repository',
  'disabled',
])
const plugin = JSON.parse(await read('plugin.json'))
for (const key of Object.keys(plugin)) {
  assert.ok(ALLOWED_PLUGIN_FIELDS.has(key), `plugin.json 包含未允许的顶层字段：${key}`)
}
assert.equal(plugin.name, 'archived-conversations')
assert.match(plugin.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
assert.equal(typeof plugin.description, 'string')
assert.ok(plugin.description.length > 20)
assert.equal(plugin.logo, 'assets/logo.svg')
assert.ok(Array.isArray(plugin.suggestedPrompts) && plugin.suggestedPrompts.length === 3)

// 3. 确认已移除无凭据隔离问题的 mcp_config.json 与独立浏览器服务
assert.equal(await exists('mcp_config.json'), false, '不应保留 mcp_config.json')
assert.equal(await exists('lib/web-server.mjs'), false, '管理界面仅通过 Antigravity UI Sidecar 拉起，不应保留独立外部服务')

// 4. UI Sidecar 清单校验
const sidecar = JSON.parse(await read('sidecars/panel/sidecar.json'))
assert.equal(sidecar.command, 'node')
assert.deepEqual(sidecar.args, ['main.mjs'])
assert.equal(sidecar.has_web_ui, true)
assert.equal(sidecar.ui_config?.views?.[0]?.entrypoint, 'SIDECAR_UI_ENTRYPOINT_AUX_PANE')
assert.equal(sidecar.ui_config?.views?.[0]?.path, '/')

// 5. 图标安全与尺寸校验
const logo = await read('assets/logo.svg')
assert.ok(Buffer.byteLength(logo) < 256 * 1024)
assert.match(logo, /^<svg\s[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
assert.match(logo, /width="128"\s+height="128"\s+viewBox="0 0 128 128"/)
for (const forbidden of [/<script/i, /<style/i, /<foreignObject/i, /<image\b/i, /\son[a-z]+\s*=/i]) {
  assert.equal(forbidden.test(logo), false, `assets/logo.svg 包含不安全内容：${forbidden}`)
}

// 6. SKILL.md 校验
const skill = await read('skills/archived-conversations/SKILL.md')
assert.match(skill, /^---\r?\nname:\s*archived-conversations\r?\n/)
assert.match(skill, /sidecar:\/\/archived-conversations\/panel\//)
assert.match(skill, /purge --confirm/)

// 7. 核心运行文件与前端安全校验
for (const file of [
  'sidecars/panel/sidecar.json',
  'sidecars/panel/main.mjs',
  'sidecars/panel/routes.mjs',
  'bin/cli.mjs',
  'lib/conversation-client.mjs',
  'lib/manager.mjs',
  'lib/grouping.mjs',
  'web/index.html',
  'web/app.css',
  'web/app.js',
  'LICENSE',
  'README.md',
]) {
  assert.equal((await stat(file)).isFile(), true, `缺少必要文件：${file}`)
}

const indexHtml = await read('web/index.html')
assert.match(indexHtml, /<script src="\/preload\.js"><\/script>/)
assert.match(indexHtml, /<script src="\/grouping\.js"><\/script>/)
assert.match(indexHtml, /<script src="\/app\.js"><\/script>/)
assert.equal(/type=["']module["']/.test(indexHtml), false, 'Sidecar HTML 必须使用经典非 module 脚本以兼容宿主 iframe 代理')
assert.match(indexHtml, /<meta name="color-scheme" content="light dark">/)
assert.match(indexHtml, /<div\s+id="calendar-popover"[^>]*popover="auto"/)
assert.match(indexHtml, /<dialog\s+id="confirm-dialog"/)
assert.equal(/alias-dialog/.test(indexHtml), false, '已移除项目命名弹窗')

// 8. README 关键内容校验
const readme = await read('README.md')
for (const phrase of ['ConversationService', 'Sidecar', '回收站', '取消归档', '永久清理', '按时间', '按项目', 'sidecar://archived-conversations/panel/']) {
  assert.ok(readme.includes(phrase), `README.md 缺少关键说明：${phrase}`)
}

console.log('verify: plugin.json、sidecar.json、零依赖约束、logo.svg、SKILL.md、前端与 README 检查全部通过')
