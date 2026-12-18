/**
 * Antigravity 归档对话管理器：
 * - 列表、归档、取消归档与永久删除全部调用 Antigravity 原生 `product.v1.ConversationService`
 * - 可恢复“回收站”索引持久化于插件数据目录（`${PLUGIN_DATA}`）
 * - 所有读写经过同一条串行 Promise 队列，回收站写入采用临时文件 + fsync + rename 原子替换
 */
import { randomUUID } from 'node:crypto'
import { promises as nodeFs } from 'node:fs'
import os from 'node:os'
import * as nodePath from 'node:path'
import { ArchiveError, errorText, extractProjectInfoFromMetadata } from './conversation-client.mjs'

export const STORE_VERSION = 1
export const MAX_BATCH_SIZE = 500
export const OUTSIDE_OF_PROJECT_ID = 'outside-of-project'

const SAFE_ENTRY_ID = /^[A-Za-z0-9_-]{8,80}$/
const TRASH_FILENAME = 'trash.json'

const nodeFsOps = {
  mkdir: (...args) => nodeFs.mkdir(...args),
  readFile: (...args) => nodeFs.readFile(...args),
  open: (...args) => nodeFs.open(...args),
  rename: (...args) => nodeFs.rename(...args),
  rm: (...args) => nodeFs.rm(...args),
}

/** 解析插件数据目录；优先显式配置 / PLUGIN_DATA，回退到 ~/.gemini/antigravity/plugin_data/archived-conversations。 */
export function resolveDataDir(options = {}, env = process.env, home = os.homedir()) {
  const configured = options?.dataDir ?? env.AGY_ARCHIVED_DATA_DIR ?? env.PLUGIN_DATA
  if (configured !== undefined && configured !== null && String(configured).trim() !== '') {
    const raw = String(configured).trim()
    if (!nodePath.isAbsolute(raw)) {
      throw new ArchiveError('INVALID_REQUEST', 'dataDir 必须是非空的绝对路径。')
    }
    return nodePath.resolve(raw)
  }
  return nodePath.join(home, '.gemini', 'antigravity', 'plugin_data', 'archived-conversations')
}

export function validateConversationId(value) {
  if (
    typeof value !== 'string'
    || value.length === 0
    || value.length > 200
    || value === '.'
    || value === '..'
    || /[\\/\u0000-\u001f\u007f]/.test(value)
  ) {
    throw new ArchiveError('INVALID_REQUEST', '对话标识无效。')
  }
  return value
}

export function validateEntryId(value) {
  if (typeof value !== 'string' || !SAFE_ENTRY_ID.test(value)) {
    throw new ArchiveError('INVALID_REQUEST', '回收站条目标识无效。')
  }
  return value
}

/** 批量标识去重并校验数量；空数组、超限或任何非法标识均拒绝整次请求。 */
export function validateBatchIds(value, label, validateId) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ArchiveError('INVALID_REQUEST', `${label} 必须是非空数组。`)
  }
  if (value.length > MAX_BATCH_SIZE) {
    throw new ArchiveError('INVALID_REQUEST', `${label} 一次最多处理 ${MAX_BATCH_SIZE} 项。`)
  }
  const unique = []
  const seen = new Set()
  for (const item of value) {
    let id
    try {
      id = validateId(item)
    } catch {
      throw new ArchiveError('INVALID_REQUEST', `${label} 中包含无效标识。`)
    }
    if (!seen.has(id)) {
      seen.add(id)
      unique.push(id)
    }
  }
  return unique
}

export function normalizeProjectId(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed === OUTSIDE_OF_PROJECT_ID) return null
  return trimmed
}

export function isConversationRunning(conversation) {
  const runState = conversation?.state?.runState
  return runState === 'RUN_STATE_RUNNING' || runState === 'RUN_STATE_CANCELLING'
}

export function extractDisplayTitle(conversation) {
  const title = typeof conversation?.annotations?.title === 'string'
    ? conversation.annotations.title.trim()
    : ''
  if (title !== '') return title
  const summary = typeof conversation?.state?.summary === 'string'
    ? conversation.state.summary.trim()
    : ''
  if (summary !== '') return summary
  return null
}

function parseTimestampMs(iso) {
  if (typeof iso !== 'string' || iso.trim() === '') return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}

async function writeJsonAtomic(fsOps, target, value) {
  await fsOps.mkdir(nodePath.dirname(target), { recursive: true })
  const temporary = `${target}.tmp-${process.pid}-${randomUUID()}`
  let handle
  try {
    handle = await fsOps.open(temporary, 'w', 0o600)
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`, 'utf8')
    await handle.sync()
  } catch (error) {
    if (handle) await handle.close().catch(() => {})
    await fsOps.rm(temporary, { force: true }).catch(() => {})
    throw new ArchiveError('STORAGE_FAILED', `写入插件状态失败：${errorText(error)}`, { cause: error })
  }
  await handle.close()
  try {
    await fsOps.rename(temporary, target)
  } catch (error) {
    await fsOps.rm(temporary, { force: true }).catch(() => {})
    throw new ArchiveError('STORAGE_FAILED', `提交插件状态失败：${errorText(error)}`, { cause: error })
  }
}

function sanitizeTrashStore(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { version: STORE_VERSION, entries: [] }
  }
  const list = Array.isArray(raw.entries) ? raw.entries : []
  const entries = []
  const seenEntries = new Set()
  const seenConvs = new Set()
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    if (typeof item.entryId !== 'string' || !SAFE_ENTRY_ID.test(item.entryId)) continue
    try {
      validateConversationId(item.conversationId)
    } catch {
      continue
    }
    if (seenEntries.has(item.entryId) || seenConvs.has(item.conversationId)) continue
    const movedAt = typeof item.movedAt === 'string' && !Number.isNaN(Date.parse(item.movedAt))
      ? item.movedAt
      : new Date(0).toISOString()
    seenEntries.add(item.entryId)
    seenConvs.add(item.conversationId)
    entries.push({
      entryId: item.entryId,
      conversationId: item.conversationId,
      movedAt,
      titleSnapshot: typeof item.titleSnapshot === 'string' && item.titleSnapshot.trim() !== ''
        ? item.titleSnapshot.trim()
        : null,
      projectIdSnapshot: normalizeProjectId(item.projectIdSnapshot),
    })
  }
  return { version: STORE_VERSION, entries }
}

/**
 * 归档对话核心管理器。
 * 所有读写操作均经 `_enqueue` 串行化，防止回收站索引与原生接口并发冲突。
 */
export class ArchivedConversationsManager {
  /**
   * @param {{
   *   client: import('./conversation-client.mjs').ConversationServiceClient,
   *   dataDir: string,
   *   currentConversationId?: string | (() => string | null),
   *   fsOps?: typeof nodeFsOps,
   *   now?: () => number,
   *   randomId?: () => string,
   * }} deps
   */
  constructor(deps) {
    if (!deps?.client) throw new TypeError('ArchivedConversationsManager 缺少依赖：client')
    if (!deps?.dataDir) throw new TypeError('ArchivedConversationsManager 缺少依赖：dataDir')
    this.client = deps.client
    this.dataDir = nodePath.resolve(deps.dataDir)
    this.trashFile = nodePath.join(this.dataDir, TRASH_FILENAME)
    this._getCurrentConversationId = typeof deps.currentConversationId === 'function'
      ? deps.currentConversationId
      : () => (deps.currentConversationId !== undefined
        ? deps.currentConversationId
        : (process.env.ANTIGRAVITY_CONVERSATION_ID || null))
    this.fs = deps.fsOps ?? nodeFsOps
    this.now = deps.now ?? (() => Date.now())
    this.randomId = deps.randomId ?? randomUUID
    this._projectMetaCache = new Map()
    this._tail = Promise.resolve()
  }

  _enqueue(operation) {
    const result = this._tail.then(() => operation())
    this._tail = result.then(() => undefined, () => undefined)
    return result
  }

  async _readTrashStore() {
    try {
      const text = await this.fs.readFile(this.trashFile, 'utf8')
      return sanitizeTrashStore(JSON.parse(text))
    } catch (error) {
      if (error?.code === 'ENOENT' || error instanceof SyntaxError) {
        return { version: STORE_VERSION, entries: [] }
      }
      throw new ArchiveError('STORAGE_FAILED', `读取回收站索引失败：${errorText(error)}`, { cause: error })
    }
  }

  async _writeTrashStore(store) {
    await writeJsonAtomic(this.fs, this.trashFile, {
      version: STORE_VERSION,
      entries: store.entries,
    })
  }

  _currentId() {
    const value = this._getCurrentConversationId()
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
  }

  _assertCanMutateDestructive(conversation) {
    const currentId = this._currentId()
    if (currentId && conversation.id === currentId) {
      throw new ArchiveError('CONVERSATION_CURRENT', '不能对当前正在使用的对话执行移入回收站或永久清理。')
    }
    if (isConversationRunning(conversation)) {
      throw new ArchiveError('CONVERSATION_ACTIVE', '该对话仍在运行或取消中，请等待结束后再试。')
    }
  }

  async _resolveMissingProjectMeta(conversationList) {
    if (typeof this.client.getConversationMetadata !== 'function') return
    const pending = new Map()
    for (const conv of conversationList) {
      const projectId = normalizeProjectId(conv?.metadata?.projectId)
      if (!projectId || this._projectMetaCache.has(projectId) || pending.has(projectId)) continue
      pending.set(projectId, conv.id)
    }
    if (pending.size === 0) return

    const entries = [...pending.entries()]
    const concurrency = 6
    let cursor = 0
    const worker = async () => {
      while (cursor < entries.length) {
        const idx = cursor
        cursor += 1
        const [projectId, conversationId] = entries[idx]
        try {
          const raw = await this.client.getConversationMetadata(conversationId)
          const info = extractProjectInfoFromMetadata(raw)
          if (info && (info.name || info.path)) {
            this._projectMetaCache.set(projectId, info)
          }
        } catch {
          // 单个元数据解析失败不影响主列表，下次刷新仍可重试
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, () => worker()))
  }

  _formatConversationItem(conversation, extra = {}) {
    const projectId = normalizeProjectId(conversation?.metadata?.projectId)
    const resolvedMeta = projectId ? (this._projectMetaCache.get(projectId) ?? null) : null
    const resolvedProjectName = resolvedMeta?.name ?? null
    const projectPath = resolvedMeta?.path ?? null
    const currentId = this._currentId()
    const runState = typeof conversation?.state?.runState === 'string'
      ? conversation.state.runState
      : 'RUN_STATE_IDLE'
    const title = typeof conversation?.annotations?.title === 'string' && conversation.annotations.title.trim() !== ''
      ? conversation.annotations.title.trim()
      : null
    const summary = typeof conversation?.state?.summary === 'string' && conversation.state.summary.trim() !== ''
      ? conversation.state.summary.trim()
      : null
    const tags = Array.isArray(conversation?.annotations?.tags)
      ? conversation.annotations.tags.filter(t => typeof t === 'string' && t.trim() !== '')
      : []

    return {
      ...extra,
      conversationId: conversation.id,
      title,
      summary,
      displayTitle: title ?? summary ?? extra.titleSnapshot ?? null,
      projectId,
      projectTitle: projectId ? resolvedProjectName : null,
      projectPath,
      createTime: conversation?.metadata?.createTime ?? null,
      updateTime: conversation?.state?.updateTime ?? conversation?.metadata?.createTime ?? null,
      runState,
      running: isConversationRunning(conversation),
      isCurrent: Boolean(currentId && conversation.id === currentId),
      pinned: conversation?.annotations?.pinned === true,
      starred: conversation?.annotations?.starred === true,
      tags,
    }
  }

  async _readStateUnlocked() {
    const [conversations, trashStore] = await Promise.all([
      this.client.listAllConversations({ includeArchived: true, parentConversationId: '' }),
      this._readTrashStore(),
    ])

    // 只保留顶层对话（排除隐藏子代理对话），分别收集未归档与已归档
    const unarchivedMap = new Map()
    const archivedMap = new Map()
    const topLevel = []
    for (const conv of conversations) {
      if (!conv || typeof conv.id !== 'string') continue
      if (conv.metadata?.parentConversationId) continue
      topLevel.push(conv)
      if (conv.annotations?.archived === true) {
        archivedMap.set(conv.id, conv)
      } else {
        unarchivedMap.set(conv.id, conv)
      }
    }

    // 自动对账：若回收站条目已在原生界面被取消归档或永久删除，则移除过期索引
    const validTrashEntries = []
    const trashedConvIds = new Set()
    let trashChanged = false
    for (const entry of trashStore.entries) {
      const nativeConv = archivedMap.get(entry.conversationId)
      if (!nativeConv) {
        trashChanged = true
        continue
      }
      validTrashEntries.push(entry)
      trashedConvIds.add(entry.conversationId)
    }
    if (trashChanged) {
      await this._writeTrashStore({ version: STORE_VERSION, entries: validTrashEntries })
    }

    await this._resolveMissingProjectMeta(topLevel)

    const sortByLastActivity = (left, right) => {
      const rightMs = parseTimestampMs(right.updateTime) ?? parseTimestampMs(right.createTime) ?? 0
      const leftMs = parseTimestampMs(left.updateTime) ?? parseTimestampMs(left.createTime) ?? 0
      return (rightMs - leftMs) || left.conversationId.localeCompare(right.conversationId)
    }

    const unarchived = []
    for (const conv of unarchivedMap.values()) {
      unarchived.push(this._formatConversationItem(conv))
    }
    unarchived.sort(sortByLastActivity)

    const archived = []
    for (const [id, conv] of archivedMap.entries()) {
      if (trashedConvIds.has(id)) continue
      archived.push(this._formatConversationItem(conv))
    }
    archived.sort(sortByLastActivity)

    const trash = validTrashEntries.map((entry) => {
      const conv = archivedMap.get(entry.conversationId)
      const item = this._formatConversationItem(conv, {
        entryId: entry.entryId,
        movedAt: entry.movedAt,
        titleSnapshot: entry.titleSnapshot,
      })
      delete item.titleSnapshot
      return item
    })
    trash.sort(sortByLastActivity)

    return {
      unarchived,
      archived,
      trash,
      currentConversationId: this._currentId(),
      generatedAt: new Date(this.now()).toISOString(),
    }
  }

  /** 读取当前未归档、已归档与回收站快照。 */
  async snapshot() {
    return this._enqueue(() => this._readStateUnlocked())
  }

  async _archiveUnlocked(conversationId) {
    const conv = await this.client.getConversation(conversationId)
    if (!conv) {
      throw new ArchiveError('CONVERSATION_MISSING', '找不到该对话，可能已被删除。')
    }
    if (conv.annotations?.archived !== true) {
      await this.client.updateConversation(conversationId, { archived: true })
    }
    return { conversationId }
  }

  /** 原生归档单个对话。 */
  async archiveConversation(conversationId) {
    validateConversationId(conversationId)
    return this._enqueue(async () => {
      const result = await this._archiveUnlocked(conversationId)
      return {
        state: await this._readStateUnlocked(),
        result,
      }
    })
  }

  async _unarchiveUnlocked(conversationId) {
    const trashStore = await this._readTrashStore()
    if (trashStore.entries.some(entry => entry.conversationId === conversationId)) {
      throw new ArchiveError('NOT_ARCHIVED', '该对话目前位于回收站中，请先在“回收站”还原。')
    }
    const conv = await this.client.getConversation(conversationId)
    if (!conv) {
      throw new ArchiveError('CONVERSATION_MISSING', '找不到该对话，可能已被删除。')
    }
    if (conv.annotations?.archived !== true) {
      throw new ArchiveError('NOT_ARCHIVED', '该对话不在已归档列表中，可能已被取消归档。')
    }
    await this.client.updateConversation(conversationId, { archived: false })
    return { conversationId }
  }

  /** 原生取消归档单个对话。 */
  async unarchive(conversationId) {
    validateConversationId(conversationId)
    return this._enqueue(async () => {
      const result = await this._unarchiveUnlocked(conversationId)
      return { state: await this._readStateUnlocked(), result }
    })
  }

  async _moveToTrashUnlocked(conversationId) {
    const trashStore = await this._readTrashStore()
    if (trashStore.entries.some(entry => entry.conversationId === conversationId)) {
      throw new ArchiveError('ALREADY_IN_TRASH', '该对话已在回收站中。')
    }
    const conv = await this.client.getConversation(conversationId)
    if (!conv) {
      throw new ArchiveError('CONVERSATION_MISSING', '找不到该对话，可能已被外部删除。')
    }
    if (conv.annotations?.archived !== true) {
      throw new ArchiveError('NOT_ARCHIVED', '仅已归档的对话可以移入回收站。')
    }
    this._assertCanMutateDestructive(conv)

    const entryId = this.randomId()
    const nextEntry = {
      entryId,
      conversationId,
      movedAt: new Date(this.now()).toISOString(),
      titleSnapshot: extractDisplayTitle(conv),
      projectIdSnapshot: normalizeProjectId(conv?.metadata?.projectId),
    }
    trashStore.entries.push(nextEntry)
    await this._writeTrashStore(trashStore)
    return { entryId, conversationId }
  }

  /** 将已归档且空闲的对话移入回收站。 */
  async moveToTrash(conversationId) {
    validateConversationId(conversationId)
    return this._enqueue(async () => {
      const result = await this._moveToTrashUnlocked(conversationId)
      return { state: await this._readStateUnlocked(), result }
    })
  }

  async _restoreFromTrashUnlocked(entryId) {
    const trashStore = await this._readTrashStore()
    const index = trashStore.entries.findIndex(entry => entry.entryId === entryId)
    if (index === -1) {
      throw new ArchiveError('ENTRY_NOT_FOUND', '回收站中找不到该条目，可能已被还原或清理。')
    }
    const entry = trashStore.entries[index]
    const conv = await this.client.getConversation(entry.conversationId)
    if (!conv) {
      trashStore.entries.splice(index, 1)
      await this._writeTrashStore(trashStore)
      throw new ArchiveError('CONVERSATION_MISSING', '该对话在 Antigravity 中已不存在，已清理过期回收站记录。')
    }
    if (conv.annotations?.archived !== true) {
      await this.client.updateConversation(entry.conversationId, { archived: true })
    }
    trashStore.entries.splice(index, 1)
    await this._writeTrashStore(trashStore)
    return { entryId, conversationId: entry.conversationId }
  }

  /** 从回收站还原回“已归档”列表。 */
  async restoreFromTrash(entryId) {
    validateEntryId(entryId)
    return this._enqueue(async () => {
      const result = await this._restoreFromTrashUnlocked(entryId)
      return { state: await this._readStateUnlocked(), result }
    })
  }

  async _purgeFromTrashUnlocked(entryId) {
    const trashStore = await this._readTrashStore()
    const index = trashStore.entries.findIndex(entry => entry.entryId === entryId)
    if (index === -1) {
      throw new ArchiveError('ENTRY_NOT_FOUND', '回收站中找不到该条目，可能已被还原或清理。')
    }
    const entry = trashStore.entries[index]
    const conv = await this.client.getConversation(entry.conversationId)
    if (!conv) {
      trashStore.entries.splice(index, 1)
      await this._writeTrashStore(trashStore)
      throw new ArchiveError('CONVERSATION_MISSING', '该对话在 Antigravity 中已不存在，已清理过期回收站记录。')
    }
    if (conv.annotations?.archived !== true) {
      trashStore.entries.splice(index, 1)
      await this._writeTrashStore(trashStore)
      throw new ArchiveError('NOT_ARCHIVED', '该对话已在外部被取消归档，已中止永久清理并移除回收站记录。')
    }
    this._assertCanMutateDestructive(conv)

    // 调用 Antigravity 原生 DeleteConversation 永久删除
    await this.client.deleteConversation(entry.conversationId)
    trashStore.entries.splice(index, 1)
    await this._writeTrashStore(trashStore)
    return { entryId, conversationId: entry.conversationId }
  }

  /** 永久删除回收站条目（调用原生 DeleteConversation）；强制要求 confirm: true。 */
  async purgeFromTrash(entryId, options = {}) {
    validateEntryId(entryId)
    if (options?.confirm !== true) {
      throw new ArchiveError('CONFIRMATION_REQUIRED', '永久清理需要明确确认（confirm: true）。')
    }
    return this._enqueue(async () => {
      const result = await this._purgeFromTrashUnlocked(entryId)
      return { state: await this._readStateUnlocked(), result }
    })
  }

  async _runBatchUnlocked(ids, task) {
    const succeeded = []
    const failed = []
    for (const id of ids) {
      try {
        await task(id)
        succeeded.push(id)
      } catch (error) {
        const known = error instanceof ArchiveError
        failed.push({
          id,
          code: known ? error.code : 'INTERNAL',
          message: known ? error.message : errorText(error),
        })
      }
    }
    return { requested: ids.length, succeeded, failed }
  }

  /** 批量原生归档（与 Antigravity 原生归档完全同源同步）。 */
  async archiveMany(conversationIds) {
    const ids = validateBatchIds(conversationIds, 'conversationIds', validateConversationId)
    return this._enqueue(async () => {
      const result = await this._runBatchUnlocked(ids, id => this._archiveUnlocked(id))
      return { state: await this._readStateUnlocked(), result }
    })
  }

  /** 批量原生取消归档。 */
  async unarchiveMany(conversationIds) {
    const ids = validateBatchIds(conversationIds, 'conversationIds', validateConversationId)
    return this._enqueue(async () => {
      const result = await this._runBatchUnlocked(ids, id => this._unarchiveUnlocked(id))
      return { state: await this._readStateUnlocked(), result }
    })
  }

  /** 批量移入回收站。 */
  async moveToTrashMany(conversationIds) {
    const ids = validateBatchIds(conversationIds, 'conversationIds', validateConversationId)
    return this._enqueue(async () => {
      const result = await this._runBatchUnlocked(ids, id => this._moveToTrashUnlocked(id))
      return { state: await this._readStateUnlocked(), result }
    })
  }

  /** 批量从回收站还原。 */
  async restoreFromTrashMany(entryIds) {
    const ids = validateBatchIds(entryIds, 'entryIds', validateEntryId)
    return this._enqueue(async () => {
      const result = await this._runBatchUnlocked(ids, id => this._restoreFromTrashUnlocked(id))
      return { state: await this._readStateUnlocked(), result }
    })
  }

  /** 批量永久清理（原生 DeleteConversation）；整次请求强制要求 confirm: true。 */
  async purgeFromTrashMany(entryIds, options = {}) {
    const ids = validateBatchIds(entryIds, 'entryIds', validateEntryId)
    if (options?.confirm !== true) {
      throw new ArchiveError('CONFIRMATION_REQUIRED', '永久清理需要明确确认（confirm: true）。')
    }
    return this._enqueue(async () => {
      const result = await this._runBatchUnlocked(ids, id => this._purgeFromTrashUnlocked(id))
      return { state: await this._readStateUnlocked(), result }
    })
  }
}
