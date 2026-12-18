/**
 * Antigravity UI Sidecar 路由注册（与 sidecar_sdk 解耦，便于单元测试直接校验）。
 *
 * 所有业务接口均使用 POST，由 Antigravity SidecarApp 强制校验 X-Sidecar-Token。
 * 返回对象采用 `{ body, contentType, status, headers }`，兼容 SidecarApp 原生响应协议。
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ArchiveError, errorText } from '../../lib/conversation-client.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..', '..')
const WEB_DIR = path.join(ROOT_DIR, 'web')
const GROUPING_PATH = path.join(ROOT_DIR, 'lib', 'grouping.mjs')

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}

class FallbackResponse {
  constructor(body, { contentType = 'text/plain', status = 200, headers } = {}) {
    this.body = body
    this.contentType = contentType
    this.status = status
    this.headers = headers
  }
}

export function buildClassicGroupingScript(esmSource) {
  const body = esmSource.replace(/^export\s+(?=function\s+)/gm, '')
  return [
    '(() => {',
    "'use strict';",
    body,
    'window.__AAC_GROUPING__ = { parseTimeMs, itemTimestamp, blocksDestructive, formatProjectLabel, formatDate, formatTimeOfDay, toLocalDayKey, parseLocalDayKey, shiftLocalDays, daysInMonth, computeDatePresetRange, computeMonthRange, computeYearRange, filterByDateRange, dayGroup, filterItems, computeGroups };',
    '})();',
    '',
  ].join('\n')
}

export async function registerSidecarRoutes(app, {
  manager,
  Response: ResponseCtor = FallbackResponse,
  setActiveConversationId,
  log = null,
}) {
  const makeResponse = (body, { contentType, status = 200, headers = NO_STORE_HEADERS }) => (
    new ResponseCtor(body, { contentType, status, headers })
  )

  const jsonResponse = (status, payload) => makeResponse(JSON.stringify(payload), {
    status,
    contentType: 'application/json; charset=utf-8',
    headers: NO_STORE_HEADERS,
  })

  const handleError = (error) => {
    if (error instanceof ArchiveError) {
      return jsonResponse(error.status ?? 500, {
        ok: false,
        error: { code: error.code, message: error.message },
      })
    }
    return jsonResponse(500, {
      ok: false,
      error: { code: 'INTERNAL', message: errorText(error) || '操作失败，请稍后重试。' },
    })
  }

  const [indexHtml, cssText, appJsText, groupingSource] = await Promise.all([
    fs.readFile(path.join(WEB_DIR, 'index.html'), 'utf8'),
    fs.readFile(path.join(WEB_DIR, 'app.css'), 'utf8'),
    fs.readFile(path.join(WEB_DIR, 'app.js'), 'utf8'),
    fs.readFile(GROUPING_PATH, 'utf8'),
  ])
  const groupingClassicJs = buildClassicGroupingScript(groupingSource)

  app.page('/', () => {
    log?.('GET / -> 200')
    return makeResponse(indexHtml, {
      status: 200,
      contentType: 'text/html; charset=utf-8',
      headers: NO_STORE_HEADERS,
    })
  })

  app.api('/app.css', () => {
    log?.('GET /app.css -> 200')
    return makeResponse(cssText, {
      status: 200,
      contentType: 'text/css; charset=utf-8',
      headers: NO_STORE_HEADERS,
    })
  }, 'GET')

  app.api('/grouping.js', () => {
    log?.('GET /grouping.js -> 200')
    return makeResponse(groupingClassicJs, {
      status: 200,
      contentType: 'application/javascript; charset=utf-8',
      headers: NO_STORE_HEADERS,
    })
  }, 'GET')

  app.api('/app.js', () => {
    log?.('GET /app.js -> 200')
    return makeResponse(appJsText, {
      status: 200,
      contentType: 'application/javascript; charset=utf-8',
      headers: NO_STORE_HEADERS,
    })
  }, 'GET')

  const syncCurrentConv = (data) => {
    if (typeof data?.currentConversationId === 'string' && data.currentConversationId.trim() !== '') {
      setActiveConversationId?.(data.currentConversationId.trim())
    }
  }

  app.api('/api/state', async (data = {}) => {
    try {
      syncCurrentConv(data)
      const state = await manager.snapshot()
      return jsonResponse(200, { ok: true, state })
    } catch (error) {
      return handleError(error)
    }
  }, 'POST')

  app.api('/api/unarchived/archive', async (data = {}) => {
    try {
      syncCurrentConv(data)
      const ids = data.conversationIds
      const out = Array.isArray(ids) && ids.length === 1
        ? await manager.archiveConversation(ids[0]).then(({ state, result }) => ({
          state,
          result: { requested: 1, succeeded: [result.conversationId], failed: [] },
        }))
        : await manager.archiveMany(ids)
      return jsonResponse(200, { ok: true, ...out })
    } catch (error) {
      return handleError(error)
    }
  }, 'POST')

  app.api('/api/archived/unarchive', async (data = {}) => {
    try {
      syncCurrentConv(data)
      const ids = data.conversationIds
      const out = Array.isArray(ids) && ids.length === 1
        ? await manager.unarchive(ids[0]).then(({ state, result }) => ({
          state,
          result: { requested: 1, succeeded: [result.conversationId], failed: [] },
        }))
        : await manager.unarchiveMany(ids)
      return jsonResponse(200, { ok: true, ...out })
    } catch (error) {
      return handleError(error)
    }
  }, 'POST')

  app.api('/api/trash/move', async (data = {}) => {
    try {
      syncCurrentConv(data)
      const ids = data.conversationIds
      const out = Array.isArray(ids) && ids.length === 1
        ? await manager.moveToTrash(ids[0]).then(({ state, result }) => ({
          state,
          result: { requested: 1, succeeded: [result.conversationId], failed: [], entryId: result.entryId },
        }))
        : await manager.moveToTrashMany(ids)
      return jsonResponse(200, { ok: true, ...out })
    } catch (error) {
      return handleError(error)
    }
  }, 'POST')

  app.api('/api/trash/restore', async (data = {}) => {
    try {
      syncCurrentConv(data)
      const ids = data.entryIds
      const out = Array.isArray(ids) && ids.length === 1
        ? await manager.restoreFromTrash(ids[0]).then(({ state, result }) => ({
          state,
          result: { requested: 1, succeeded: [result.entryId], failed: [] },
        }))
        : await manager.restoreFromTrashMany(ids)
      return jsonResponse(200, { ok: true, ...out })
    } catch (error) {
      return handleError(error)
    }
  }, 'POST')

  app.api('/api/trash/purge', async (data = {}) => {
    try {
      syncCurrentConv(data)
      const ids = data.entryIds
      const confirm = data.confirm === true
      const out = Array.isArray(ids) && ids.length === 1
        ? await manager.purgeFromTrash(ids[0], { confirm }).then(({ state, result }) => ({
          state,
          result: { requested: 1, succeeded: [result.entryId], failed: [] },
        }))
        : await manager.purgeFromTrashMany(ids, { confirm })
      return jsonResponse(200, { ok: true, ...out })
    } catch (error) {
      return handleError(error)
    }
  }, 'POST')
}
