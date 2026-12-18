import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { ArchivedConversationsManager } from '../lib/manager.mjs'
import { registerSidecarRoutes } from '../sidecars/panel/routes.mjs'

function createFakeSidecarApp() {
  const pages = new Map()
  const apis = new Map()
  return {
    pages,
    apis,
    page(route, handler) { pages.set(route, handler) },
    api(route, handler, method = 'POST') {
      if (!apis.has(route)) apis.set(route, new Map())
      apis.get(route).set(method.toUpperCase(), handler)
    },
  }
}

function createMockClient() {
  const store = new Map([
    ['conv-sc-unarch', {
      id: 'conv-sc-unarch',
      metadata: { createTime: '2026-12-10T00:00:00Z', projectId: 'proj-sc-1', rootConversationId: 'conv-sc-unarch' },
      annotations: { title: 'Unarchived Chat', archived: false },
      state: { summary: 'Unarchived', runState: 'RUN_STATE_IDLE', updateTime: '2026-12-17T00:00:00Z' },
    }],
    ['conv-sc-1', {
      id: 'conv-sc-1',
      metadata: { createTime: '2026-12-10T00:00:00Z', projectId: 'proj-sc-1', rootConversationId: 'conv-sc-1' },
      annotations: { title: 'Sidecar Panel Chat', archived: true },
      state: { summary: 'Summary', runState: 'RUN_STATE_IDLE', updateTime: '2026-12-15T00:00:00Z' },
    }],
    ['conv-sc-active', {
      id: 'conv-sc-active',
      metadata: { createTime: '2026-12-10T00:00:00Z', projectId: 'outside-of-project', rootConversationId: 'conv-sc-active' },
      annotations: { title: 'Active Chat', archived: true },
      state: { summary: 'Active', runState: 'RUN_STATE_IDLE', updateTime: '2026-12-16T00:00:00Z' },
    }],
  ])
  return {
    store,
    async listAllConversations() { return [...store.values()].map(c => structuredClone(c)) },
    async getConversation(id) { return store.has(id) ? structuredClone(store.get(id)) : null },
    async updateConversation(id, annotations) {
      const c = store.get(id)
      c.annotations = { ...(c.annotations ?? {}), ...annotations }
      return structuredClone(c)
    },
    async deleteConversation(id) {
      store.delete(id)
      return { conversationId: id }
    },
  }
}

test('Sidecar 路由覆盖静态页面、preload 注入、POST API 全链路与当前对话保护', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-sidecar-test-'))
  const client = createMockClient()
  let activeId = null
  const manager = new ArchivedConversationsManager({
    client,
    dataDir: tmpDir,
    currentConversationId: () => activeId,
    randomId: () => 'entry-sc-0001',
  })
  const app = createFakeSidecarApp()
  await registerSidecarRoutes(app, {
    manager,
    setActiveConversationId: (id) => { activeId = id },
  })

  try {
    // 1. HTML 与静态资源
    const htmlResp = await app.pages.get('/')()
    assert.equal(htmlResp.status, 200)
    assert.equal(htmlResp.headers['Cache-Control'], 'no-store')
    assert.match(htmlResp.body, /<meta http-equiv="Content-Security-Policy" content="frame-src 'none'; child-src 'none'; object-src 'none'">/)
    assert.match(htmlResp.body, /<script src="\/preload\.js"><\/script>/)

    assert.equal((await app.apis.get('/app.css').get('GET')()).status, 200)
    const groupingResp = await app.apis.get('/grouping.js').get('GET')()
    assert.equal(groupingResp.status, 200)
    const appJsResp = await app.apis.get('/app.js').get('GET')()
    assert.equal(appJsResp.status, 200)

    // 校验经典脚本在非 module 浏览器上下文中可执行
    const sandbox = { window: {} }
    vm.runInNewContext(groupingResp.body, sandbox)
    for (const fn of [
      'blocksDestructive',
      'computeDatePresetRange',
      'computeGroups',
      'computeMonthRange',
      'computeYearRange',
      'dayGroup',
      'filterByDateRange',
      'filterItems',
      'formatDate',
      'formatProjectLabel',
      'formatTimeOfDay',
      'toLocalDayKey',
    ]) {
      assert.equal(typeof sandbox.window.__AAC_GROUPING__?.[fn], 'function', `grouping.js 应导出 ${fn}`)
    }
    assert.doesNotThrow(() => new vm.Script(appJsResp.body), 'app.js 必须为合法经典脚本（非 ES Module）')

    // 2. 所有业务 API 均为 POST（确保走 SidecarApp 的 x-sidecar-token 校验），且已移除命名项目路由
    for (const route of ['/api/state', '/api/unarchived/archive', '/api/archived/unarchive', '/api/trash/move', '/api/trash/restore', '/api/trash/purge']) {
      assert.ok(app.apis.get(route)?.has('POST'), `${route} 必须使用 POST`)
      assert.equal(app.apis.get(route)?.has('GET'), false, `${route} 不应暴露未鉴权的 GET`)
    }
    assert.equal(app.apis.has('/api/projects/alias'), false, '不应保留项目命名接口')

    const callPost = async (route, body = {}) => {
      const resp = await app.apis.get(route).get('POST')(body)
      return { status: resp.status, json: JSON.parse(resp.body) }
    }

    // 3. 拉取状态并同步当前活动对话
    const s1 = await callPost('/api/state', { currentConversationId: 'conv-sc-active' })
    assert.equal(s1.status, 200)
    assert.equal(s1.json.state.unarchived.length, 1)
    assert.equal(s1.json.state.archived.length, 2)
    assert.equal(s1.json.state.archived.find(i => i.conversationId === 'conv-sc-active').isCurrent, true)

    // 未归档批量归档（与原生 archived: true 同步）
    const archivedNow = await callPost('/api/unarchived/archive', { conversationIds: ['conv-sc-unarch'] })
    assert.equal(archivedNow.status, 200)
    assert.equal(archivedNow.json.state.unarchived.length, 0)
    assert.equal(archivedNow.json.state.archived.length, 3)
    assert.equal(client.store.get('conv-sc-unarch').annotations.archived, true)

    // 当前活动对话禁止移入回收站
    const blocked = await callPost('/api/trash/move', { conversationIds: ['conv-sc-active'], currentConversationId: 'conv-sc-active' })
    assert.equal(blocked.status, 409)
    assert.equal(blocked.json.error.code, 'CONVERSATION_CURRENT')

    // 4. 移入回收站 → 未确认清理被拒 → 确认永久清理
    const trashed = await callPost('/api/trash/move', { conversationIds: ['conv-sc-1'] })
    assert.equal(trashed.status, 200)
    assert.equal(trashed.json.state.trash.length, 1)

    const rejected = await callPost('/api/trash/purge', { entryIds: ['entry-sc-0001'], confirm: false })
    assert.equal(rejected.status, 400)
    assert.equal(rejected.json.error.code, 'CONFIRMATION_REQUIRED')
    assert.equal(client.store.has('conv-sc-1'), true)

    const purged = await callPost('/api/trash/purge', { entryIds: ['entry-sc-0001'], confirm: true })
    assert.equal(purged.status, 200)
    assert.equal(purged.json.state.trash.length, 0)
    assert.equal(client.store.has('conv-sc-1'), false)
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})

test('真实 SidecarApp + Response 集成：GET / 与静态资源不崩溃且 POST 强制校验 X-Sidecar-Token', async (t) => {
  const sdkPath = path.join(os.homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'index.mjs')
  if (!existsSync(sdkPath)) {
    t.skip('当前环境未安装 Antigravity sidecar_sdk')
    return
  }

  const { SidecarApp, Response } = await import(pathToFileURL(sdkPath).href)
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-sidecar-real-'))
  const prevEnv = {
    ANTIGRAVITY_LS_ADDRESS: process.env.ANTIGRAVITY_LS_ADDRESS,
    ANTIGRAVITY_CSRF_TOKEN: process.env.ANTIGRAVITY_CSRF_TOKEN,
    ANTIGRAVITY_SIDECAR_WEB_PORT: process.env.ANTIGRAVITY_SIDECAR_WEB_PORT,
    ANTIGRAVITY_SIDECAR_UI_TOKEN: process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN,
  }
  const uiToken = 'unit-test-ui-token'
  process.env.ANTIGRAVITY_LS_ADDRESS = '127.0.0.1:9'
  process.env.ANTIGRAVITY_CSRF_TOKEN = 'unit-test-csrf'
  process.env.ANTIGRAVITY_SIDECAR_WEB_PORT = '0'
  process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN = uiToken

  const client = createMockClient()
  let activeId = null
  const manager = new ArchivedConversationsManager({
    client,
    dataDir: tmpDir,
    currentConversationId: () => activeId,
  })
  const app = new SidecarApp()
  await registerSidecarRoutes(app, {
    manager,
    Response,
    setActiveConversationId: (id) => { activeId = id },
  })
  const server = await app.run()
  const baseUrl = `http://127.0.0.1:${server.address().port}`

  try {
    const htmlRes = await fetch(`${baseUrl}/`)
    assert.equal(htmlRes.status, 200)
    assert.match(htmlRes.headers.get('content-type') ?? '', /text\/html/)
    const htmlText = await htmlRes.text()
    assert.match(htmlText, /<script src="\/preload\.js"><\/script>/)

    for (const asset of ['/preload.js', '/app.css', '/grouping.js', '/app.js']) {
      const res = await fetch(`${baseUrl}${asset}`)
      assert.equal(res.status, 200, `${asset} 应返回 200`)
    }

    const unauthRes = await fetch(`${baseUrl}/api/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal(unauthRes.status, 401)

    const authRes = await fetch(`${baseUrl}/api/state`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sidecar-Token': uiToken,
      },
      body: JSON.stringify({ currentConversationId: 'conv-sc-active' }),
    })
    assert.equal(authRes.status, 200)
    const body = await authRes.json()
    assert.equal(body.ok, true)
    assert.equal(body.state.archived.length, 2)
    assert.equal(body.state.archived.find(i => i.conversationId === 'conv-sc-active').isCurrent, true)
  } finally {
    await app.close()
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})
