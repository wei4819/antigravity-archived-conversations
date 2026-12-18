/**
 * Antigravity 原生 ConversationService Connect HTTP+JSON 客户端。
 *
 * 仅调用官方文档化的 `product.v1.ConversationService` 接口：
 * - ListConversations
 * - GetConversation
 * - UpdateConversation
 * - DeleteConversation
 */

import { execFile } from 'node:child_process'

export const CONVERSATION_SERVICE_PREFIX = '/product.v1.ConversationService/'
export const DEFAULT_TIMEOUT_MS = 15_000
export const DEFAULT_METADATA_TIMEOUT_MS = 4_000
export const DEFAULT_MAX_PAGES = 50

const STATUS_BY_CODE = {
  INVALID_REQUEST: 400,
  CONFIRMATION_REQUIRED: 400,
  NOT_CONFIGURED: 503,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  CONVERSATION_MISSING: 404,
  ENTRY_NOT_FOUND: 404,
  NOT_ARCHIVED: 409,
  ALREADY_IN_TRASH: 409,
  CONVERSATION_ACTIVE: 409,
  CONVERSATION_CURRENT: 409,
  NETWORK: 502,
  INVALID_RESPONSE: 502,
  API_ERROR: 502,
  STORAGE_FAILED: 500,
  INTERNAL: 500,
}

/** 带稳定错误码的可展示错误。 */
export class ArchiveError extends Error {
  constructor(code, message, options = {}) {
    super(message, options)
    this.name = 'ArchiveError'
    this.code = code
    this.status = STATUS_BY_CODE[code] ?? 500
  }
}

export function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

/** 规范化 Language Server 地址（支持 host:port 或 http(s)://host:port）。 */
export function normalizeLsBaseUrl(rawAddress) {
  if (typeof rawAddress !== 'string' || rawAddress.trim() === '') return null
  const trimmed = rawAddress.trim().replace(/\/+$/, '')
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
  const withScheme = hasScheme ? trimmed : `http://${trimmed}`
  let parsed
  try {
    parsed = new URL(withScheme)
  } catch {
    throw new ArchiveError('INVALID_REQUEST', `无效的 ANTIGRAVITY_LS_ADDRESS：${rawAddress}`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ArchiveError('INVALID_REQUEST', `不支持的服务协议：${parsed.protocol}`)
  }
  if (!parsed.hostname) {
    throw new ArchiveError('INVALID_REQUEST', `无效的 ANTIGRAVITY_LS_ADDRESS：${rawAddress}`)
  }
  return `${parsed.protocol}//${parsed.host}`
}

/** 将 file:// 工作区 URI 解码为目录显示名与标准化本地路径。 */
export function parseWorkspaceUri(rawUri) {
  if (typeof rawUri !== 'string' || rawUri.trim() === '') return null
  const trimmed = rawUri.trim()
  let pathname = trimmed
  if (/^file:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      pathname = decodeURIComponent(parsed.pathname)
      // file://host/share/... 形式保留 UNC 主机
      if (parsed.hostname && parsed.hostname !== 'localhost') {
        pathname = `//${parsed.hostname}${pathname}`
      }
    } catch {
      try {
        pathname = decodeURIComponent(trimmed.replace(/^file:\/\/\/?/i, '/'))
      } catch {
        pathname = trimmed.replace(/^file:\/\/\/?/i, '')
      }
    }
  }
  // 去掉 Windows 盘符前导斜杠：/d:/foo -> d:/foo
  const normalizedPath = pathname
    .replace(/\\/g, '/')
    .replace(/^\/([A-Za-z]:\/)/, '$1')
    .replace(/\/+$/, '')
  if (!normalizedPath) return null
  const segments = normalizedPath.split('/').filter(Boolean)
  const leaf = segments.length > 0 ? segments[segments.length - 1] : ''
  // 单独盘符（如 d:）不做文件夹名，保留路径回退
  const name = leaf && !/^[A-Za-z]:$/.test(leaf) ? leaf : null
  return { name, path: normalizedPath }
}

/** 从 Antigravity 原生 `agentapi get-conversation-metadata` 响应提取项目名与工作区路径。 */
export function extractProjectInfoFromMetadata(raw) {
  const meta = raw?.response?.conversationMetadata?.metadata
    ?? raw?.response?.conversation_metadata?.metadata
    ?? raw?.conversationMetadata?.metadata
    ?? raw?.conversation_metadata?.metadata
    ?? raw?.metadata
    ?? raw
  if (!meta || typeof meta !== 'object') return null

  const uris = []
  if (Array.isArray(meta.workspaces)) {
    for (const ws of meta.workspaces) {
      if (typeof ws?.workspaceFolderAbsoluteUri === 'string' && ws.workspaceFolderAbsoluteUri.trim() !== '') {
        uris.push(ws.workspaceFolderAbsoluteUri.trim())
      }
    }
  }
  if (Array.isArray(meta.workspaceUris)) {
    for (const uri of meta.workspaceUris) {
      if (typeof uri === 'string' && uri.trim() !== '') {
        uris.push(uri.trim())
      }
    }
  }

  const names = []
  const seenNames = new Set()
  let firstPath = null
  for (const uri of uris) {
    const parsed = parseWorkspaceUri(uri)
    if (!parsed) continue
    if (!firstPath && parsed.path) firstPath = parsed.path
    if (parsed.name && !seenNames.has(parsed.name)) {
      seenNames.add(parsed.name)
      names.push(parsed.name)
    }
  }

  if (names.length === 0 && Array.isArray(meta.workspaces)) {
    for (const ws of meta.workspaces) {
      const repoName = (typeof ws?.repository?.reportedName === 'string' && ws.repository.reportedName.trim())
        || (typeof ws?.repository?.computedName === 'string' && ws.repository.computedName.trim())
        || ''
      if (repoName && !seenNames.has(repoName)) {
        seenNames.add(repoName)
        names.push(repoName)
      }
    }
  }

  if (names.length === 0 && !firstPath) return null
  return {
    name: names.length > 0 ? names.join(', ') : null,
    path: firstPath,
  }
}

/**
 * 封装 Antigravity 本地 Language Server 的 `product.v1.ConversationService` 调用。
 */
export class ConversationServiceClient {
  /**
   * @param {{
   *   address?: string | (() => string | undefined),
   *   csrfToken?: string | (() => string | undefined),
   *   fetchImpl?: typeof fetch,
   *   timeoutMs?: number,
   *   maxPages?: number,
   * }} [options]
   */
  constructor(options = {}) {
    this._getAddress = typeof options.address === 'function'
      ? options.address
      : () => (options.address !== undefined ? options.address : process.env.ANTIGRAVITY_LS_ADDRESS)
    this._getCsrfToken = typeof options.csrfToken === 'function'
      ? options.csrfToken
      : () => (options.csrfToken !== undefined ? options.csrfToken : process.env.ANTIGRAVITY_CSRF_TOKEN)
    this._fetch = options.fetchImpl ?? globalThis.fetch
    this._metadataFetcher = typeof options.metadataFetcher === 'function' ? options.metadataFetcher : null
    this._agentApiExe = options.agentApiExe
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.metadataTimeoutMs = options.metadataTimeoutMs ?? DEFAULT_METADATA_TIMEOUT_MS
    this.maxPages = options.maxPages ?? DEFAULT_MAX_PAGES
  }

  _resolveConnection() {
    const rawAddress = this._getAddress()
    const baseUrl = normalizeLsBaseUrl(rawAddress)
    if (!baseUrl) {
      throw new ArchiveError(
        'NOT_CONFIGURED',
        '未检测到 ANTIGRAVITY_LS_ADDRESS，无法连接 Antigravity 原生 ConversationService。',
      )
    }
    const csrfToken = this._getCsrfToken() ?? ''
    return { baseUrl, csrfToken }
  }

  async _call(method, body = {}) {
    const { baseUrl, csrfToken } = this._resolveConnection()
    const url = `${baseUrl}${CONVERSATION_SERVICE_PREFIX}${method}`
    const headers = {
      'Content-Type': 'application/json',
      'Connect-Protocol-Version': '1',
    }
    if (csrfToken) {
      headers['x-antigravity-csrf-token'] = csrfToken
    }
    const signal = typeof AbortSignal?.timeout === 'function' && Number.isFinite(this.timeoutMs)
      ? AbortSignal.timeout(this.timeoutMs)
      : undefined

    let response
    try {
      response = await this._fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      })
    } catch (error) {
      if (error instanceof ArchiveError) throw error
      throw new ArchiveError('NETWORK', `无法连接到 Antigravity 服务：${errorText(error)}`, { cause: error })
    }

    const rawText = await response.text().catch(() => '')
    let parsed = null
    if (rawText.trim() !== '') {
      try {
        parsed = JSON.parse(rawText)
      } catch {
        parsed = null
      }
    }

    if (!response.ok) {
      const connectCode = typeof parsed?.code === 'string' ? parsed.code.toLowerCase() : ''
      const serverMessage = typeof parsed?.message === 'string' && parsed.message.trim() !== ''
        ? parsed.message.trim()
        : `HTTP ${response.status}`
      if (response.status === 401 || response.status === 403 || connectCode === 'unauthenticated' || connectCode === 'permission_denied') {
        throw new ArchiveError('UNAUTHORIZED', `Antigravity 服务拒绝了请求（${serverMessage}），请检查 CSRF 令牌或重启插件。`)
      }
      if (response.status === 404 || connectCode === 'not_found') {
        throw new ArchiveError('NOT_FOUND', `未找到目标对话或接口（${serverMessage}）。`)
      }
      throw new ArchiveError('API_ERROR', `Antigravity 原生接口 ${method} 调用失败：${serverMessage}`)
    }

    if (rawText.trim() === '') return {}
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ArchiveError('INVALID_RESPONSE', `Antigravity 原生接口 ${method} 返回了无法识别的 JSON 响应。`)
    }
    return parsed
  }

  /** 调用原生 ListConversations（单页）。 */
  async listConversations(params = {}) {
    const body = {}
    if (params.pageSize !== undefined) body.pageSize = params.pageSize
    if (params.pageToken !== undefined && params.pageToken !== '') body.pageToken = params.pageToken
    if (params.projectId !== undefined && params.projectId !== '') body.projectId = params.projectId
    if (params.parentConversationId !== undefined) body.parentConversationId = params.parentConversationId
    if (Array.isArray(params.tags) && params.tags.length > 0) body.tags = params.tags
    if (params.includeArchived !== undefined) body.includeArchived = Boolean(params.includeArchived)

    const response = await this._call('ListConversations', body)
    const conversations = Array.isArray(response.conversations) ? response.conversations : []
    const nextPageToken = typeof response.nextPageToken === 'string' ? response.nextPageToken : ''
    return { conversations, nextPageToken }
  }

  /** 分页拉取全部满足条件的对话，自动防止重复 token 死循环。 */
  async listAllConversations(params = {}) {
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 100))
    const all = []
    const seenIds = new Set()
    const seenTokens = new Set()
    let pageToken = ''
    for (let page = 0; page < this.maxPages; page += 1) {
      const { conversations, nextPageToken } = await this.listConversations({
        ...params,
        pageSize,
        pageToken: pageToken || undefined,
      })
      for (const conv of conversations) {
        if (conv && typeof conv.id === 'string' && !seenIds.has(conv.id)) {
          seenIds.add(conv.id)
          all.push(conv)
        }
      }
      if (!nextPageToken || seenTokens.has(nextPageToken)) break
      seenTokens.add(nextPageToken)
      pageToken = nextPageToken
    }
    return all
  }

  /** 调用原生 GetConversation。若对话不存在则返回 null。 */
  async getConversation(conversationId) {
    try {
      const response = await this._call('GetConversation', { conversationId })
      if (response && typeof response.id === 'string') return response
      if (response?.conversation && typeof response.conversation.id === 'string') return response.conversation
      throw new ArchiveError('INVALID_RESPONSE', 'GetConversation 返回缺少有效的对话对象。')
    } catch (error) {
      if (error instanceof ArchiveError && error.code === 'NOT_FOUND') return null
      throw error
    }
  }

  /** 调用原生 UpdateConversation。 */
  async updateConversation(conversationId, annotations) {
    const response = await this._call('UpdateConversation', {
      conversationId,
      annotations,
    })
    if (response && typeof response.id === 'string') return response
    if (response?.conversation && typeof response.conversation.id === 'string') return response.conversation
    return response
  }

  /** 调用原生 DeleteConversation（永久删除，不可撤销）。 */
  async deleteConversation(conversationId) {
    await this._call('DeleteConversation', { conversationId })
    return { conversationId }
  }

  /**
   * 调用 Antigravity 官方 `agentapi get-conversation-metadata` 读取会话工作区元数据。
   * 仅用于只读解析真实项目目录名称；失败或环境不可用时静默返回 null。
   */
  async getConversationMetadata(conversationId) {
    if (typeof conversationId !== 'string' || conversationId.trim() === '') return null
    if (this._metadataFetcher) {
      try {
        return await this._metadataFetcher(conversationId)
      } catch {
        return null
      }
    }
    const exe = this._agentApiExe ?? process.env.ANTIGRAVITY_AGENTAPI_EXE
    const file = exe || 'agentapi'
    const args = exe
      ? ['agentapi', 'get-conversation-metadata', conversationId]
      : ['get-conversation-metadata', conversationId]
    return new Promise((resolve) => {
      execFile(
        file,
        args,
        {
          encoding: 'utf8',
          timeout: this.metadataTimeoutMs,
          maxBuffer: 2 * 1024 * 1024,
          windowsHide: true,
        },
        (err, stdout) => {
          if (err || !stdout) return resolve(null)
          try {
            resolve(JSON.parse(stdout))
          } catch {
            resolve(null)
          }
        },
      )
    })
  }
}
