import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ArchiveError } from '../lib/conversation-client.mjs'
import {
  ArchivedConversationsManager,
  MAX_BATCH_SIZE,
  resolveDataDir,
  validateBatchIds,
  validateConversationId,
  validateEntryId,
} from '../lib/manager.mjs'

function createFakeClient(initialConversations = []) {
  const store = new Map(initialConversations.map(c => [c.id, structuredClone(c)]))
  const calls = []
  return {
    store,
    calls,
    async listAllConversations(params) {
      calls.push({ method: 'listAllConversations', params })
      return [...store.values()].map(c => structuredClone(c))
    },
    async getConversation(id) {
      calls.push({ method: 'getConversation', id })
      const found = store.get(id)
      return found ? structuredClone(found) : null
    },
    async updateConversation(id, annotations) {
      calls.push({ method: 'updateConversation', id, annotations })
      const found = store.get(id)
      if (!found) throw new ArchiveError('NOT_FOUND', 'missing')
      found.annotations = { ...(found.annotations ?? {}), ...annotations }
      return structuredClone(found)
    },
    async deleteConversation(id) {
      calls.push({ method: 'deleteConversation', id })
      if (!store.has(id)) throw new ArchiveError('NOT_FOUND', 'missing')
      store.delete(id)
      return { conversationId: id }
    },
  }
}

function makeConv(id, overrides = {}) {
  return {
    id,
    metadata: {
      createTime: '2026-12-01T10:00:00Z',
      projectId: 'proj-alpha-1111',
      rootConversationId: id,
      ...(overrides.metadata ?? {}),
    },
    annotations: {
      title: `Title ${id}`,
      archived: true,
      ...(overrides.annotations ?? {}),
    },
    state: {
      summary: `Summary ${id}`,
      runState: 'RUN_STATE_IDLE',
      updateTime: '2026-12-10T10:00:00Z',
      ...(overrides.state ?? {}),
    },
  }
}

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-archived-test-'))
  try {
    return await fn(dir)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}

test('resolveDataDir 与标识校验符合安全边界', () => {
  const custom = path.resolve('/tmp', 'agy-plugin-data')
  assert.equal(resolveDataDir({ dataDir: custom }), custom)
  assert.equal(resolveDataDir({}, { PLUGIN_DATA: custom }), custom)
  assert.throws(() => resolveDataDir({ dataDir: './relative' }), err => err.code === 'INVALID_REQUEST')

  assert.equal(validateConversationId('conv-123'), 'conv-123')
  assert.equal(validateEntryId('entry-12345678'), 'entry-12345678')
  for (const bad of ['', '..', 'a/b', 'x\ny', null]) {
    assert.throws(() => validateConversationId(bad), err => err.code === 'INVALID_REQUEST')
  }
  for (const bad of ['', 'short', '../bad', 'dot.bad', null]) {
    assert.throws(() => validateEntryId(bad), err => err.code === 'INVALID_REQUEST')
  }

  assert.deepEqual(validateBatchIds(['a', 'b', 'a'], 'ids', validateConversationId), ['a', 'b'])
  assert.throws(() => validateBatchIds([], 'ids', validateConversationId), err => err.code === 'INVALID_REQUEST')
  const tooMany = Array.from({ length: MAX_BATCH_SIZE + 1 }, (_, i) => `id-${i}`)
  assert.throws(() => validateBatchIds(tooMany, 'ids', validateConversationId), err => err.code === 'INVALID_REQUEST')
})

test('snapshot 返回顶层未归档、已归档与回收站对话，并过滤子代理会话', async () => {
  await withTempDir(async (dataDir) => {
    const client = createFakeClient([
      makeConv('arch-old', { state: { updateTime: '2026-11-05T00:00:00Z' } }),
      makeConv('arch-new', {
        metadata: { projectId: 'outside-of-project' },
        annotations: { title: '', archived: true },
        state: { summary: 'Fallback summary', updateTime: '2026-12-15T00:00:00Z' },
      }),
      makeConv('active-1', { annotations: { archived: false }, state: { updateTime: '2026-12-16T00:00:00Z' } }),
      makeConv('active-2', { annotations: { archived: false }, state: { updateTime: '2026-12-14T00:00:00Z' } }),
      makeConv('subagent-1', { metadata: { parentConversationId: 'arch-old' }, annotations: { archived: true } }),
      makeConv('subagent-2', { metadata: { parentConversationId: 'active-1' }, annotations: { archived: false } }),
    ])
    const manager = new ArchivedConversationsManager({ client, dataDir, currentConversationId: 'active-1' })
    const snap = await manager.snapshot()
    assert.deepEqual(snap.unarchived.map(i => i.conversationId), ['active-1', 'active-2'])
    assert.equal(snap.unarchived[0].isCurrent, true)
    assert.deepEqual(snap.archived.map(i => i.conversationId), ['arch-new', 'arch-old'])
    assert.equal(snap.archived[0].projectId, null)
    assert.equal(snap.archived[0].displayTitle, 'Fallback summary')
    assert.equal(snap.trash.length, 0)
  })
})

test('批量归档与 Antigravity 原生 archived 状态同源同步且逐项隔离失败', async () => {
  await withTempDir(async (dataDir) => {
    const client = createFakeClient([
      makeConv('u-1', { annotations: { archived: false } }),
      makeConv('u-2', { annotations: { archived: false }, state: { runState: 'RUN_STATE_RUNNING' } }),
    ])
    const manager = new ArchivedConversationsManager({ client, dataDir, currentConversationId: 'u-1' })

    // 未归档批量归档属于非破坏性原生归档，支持同时归档多条并自动跳过不存在项
    const res = await manager.archiveMany(['u-1', 'u-2', 'missing-id', 'u-1'])
    assert.equal(res.result.requested, 3)
    assert.deepEqual(res.result.succeeded, ['u-1', 'u-2'])
    assert.equal(res.result.failed.length, 1)
    assert.equal(res.result.failed[0].code, 'CONVERSATION_MISSING')
    assert.equal(client.store.get('u-1').annotations.archived, true)
    assert.equal(client.store.get('u-2').annotations.archived, true)
    assert.equal(res.state.unarchived.length, 0)
    assert.equal(res.state.archived.length, 2)
  })
})

test('单条流程：取消归档、移入回收站、还原、双重确认永久清理', async () => {
  await withTempDir(async (dataDir) => {
    let clock = Date.parse('2026-12-18T00:00:00Z')
    let seq = 0
    const client = createFakeClient([
      makeConv('c-1'),
      makeConv('c-2'),
    ])
    const manager = new ArchivedConversationsManager({
      client,
      dataDir,
      currentConversationId: 'current-conv',
      now: () => (clock += 1000),
      randomId: () => `entry-0000000${++seq}`,
    })

    // 取消归档 c-1
    const unarchived = await manager.unarchive('c-1')
    assert.equal(unarchived.result.conversationId, 'c-1')
    assert.equal(client.store.get('c-1').annotations.archived, false)
    assert.deepEqual(unarchived.state.archived.map(i => i.conversationId), ['c-2'])

    // 移入回收站 c-2：原生仍保持 archived: true
    const trashed = await manager.moveToTrash('c-2')
    assert.equal(trashed.result.entryId, 'entry-00000001')
    assert.equal(client.store.get('c-2').annotations.archived, true)
    assert.equal(trashed.state.archived.length, 0)
    assert.equal(trashed.state.trash.length, 1)

    // 回收站里的条目不能直接取消归档
    await assert.rejects(() => manager.unarchive('c-2'), err => err.code === 'NOT_ARCHIVED')

    // 还原 c-2 回已归档
    const restored = await manager.restoreFromTrash('entry-00000001')
    assert.equal(restored.result.conversationId, 'c-2')
    assert.equal(restored.state.archived.length, 1)
    assert.equal(restored.state.trash.length, 0)

    // 再次移入回收站并尝试永久清理
    const trashed2 = await manager.moveToTrash('c-2')
    const entryId = trashed2.result.entryId

    // 缺少 confirm: true 必须拒绝
    await assert.rejects(() => manager.purgeFromTrash(entryId, {}), err => err.code === 'CONFIRMATION_REQUIRED')
    assert.ok(client.store.has('c-2'))

    // confirm: true 调用原生 DeleteConversation
    const purged = await manager.purgeFromTrash(entryId, { confirm: true })
    assert.equal(purged.result.conversationId, 'c-2')
    assert.equal(client.store.has('c-2'), false)
    assert.equal(purged.state.trash.length, 0)
  })
})

test('活跃保护与外部变更自动对账', async () => {
  await withTempDir(async (dataDir) => {
    const client = createFakeClient([
      makeConv('running-1', { state: { runState: 'RUN_STATE_RUNNING' } }),
      makeConv('current-1'),
      makeConv('idle-1'),
    ])
    const manager = new ArchivedConversationsManager({
      client,
      dataDir,
      currentConversationId: 'current-1',
      randomId: () => 'entry-reconcile1',
    })

    await assert.rejects(() => manager.moveToTrash('running-1'), err => err.code === 'CONVERSATION_ACTIVE')
    await assert.rejects(() => manager.moveToTrash('current-1'), err => err.code === 'CONVERSATION_CURRENT')

    await manager.moveToTrash('idle-1')
    assert.equal((await manager.snapshot()).trash.length, 1)

    // 模拟用户在 Antigravity 原生界面中外部取消归档了 idle-1
    client.store.get('idle-1').annotations.archived = false
    const afterReconcile = await manager.snapshot()
    assert.equal(afterReconcile.trash.length, 0)
    assert.equal(afterReconcile.archived.map(i => i.conversationId).includes('idle-1'), false)
  })
})

test('批量操作逐项隔离失败、去重且遵守永久清理确认门槛', async () => {
  await withTempDir(async (dataDir) => {
    let seq = 0
    const client = createFakeClient([
      makeConv('c-a'),
      makeConv('c-b'),
      makeConv('c-run', { state: { runState: 'RUN_STATE_CANCELLING' } }),
    ])
    const manager = new ArchivedConversationsManager({
      client,
      dataDir,
      randomId: () => `entry-batch-000${++seq}`,
    })

    // 批量移入含运行中与不存在项：合法项成功，非法项失败并保留
    const trashBatch = await manager.moveToTrashMany(['c-a', 'c-run', 'missing', 'c-a', 'c-b'])
    assert.equal(trashBatch.result.requested, 4)
    assert.deepEqual(trashBatch.result.succeeded, ['c-a', 'c-b'])
    assert.equal(trashBatch.result.failed.length, 2)
    assert.equal(trashBatch.result.failed[0].code, 'CONVERSATION_ACTIVE')
    assert.equal(trashBatch.result.failed[1].code, 'CONVERSATION_MISSING')

    const entryIds = trashBatch.state.trash.map(t => t.entryId)
    await assert.rejects(() => manager.purgeFromTrashMany(entryIds, { confirm: false }), err => err.code === 'CONFIRMATION_REQUIRED')

    const purgeBatch = await manager.purgeFromTrashMany([...entryIds, 'entry-missing-99'], { confirm: true })
    assert.equal(purgeBatch.result.succeeded.length, 2)
    assert.equal(purgeBatch.result.failed.length, 1)
    assert.equal(purgeBatch.result.failed[0].code, 'ENTRY_NOT_FOUND')
    assert.equal(client.store.has('c-a'), false)
    assert.equal(client.store.has('c-b'), false)
    assert.equal(client.store.has('c-run'), true)
  })
})

test('自动通过 getConversationMetadata 为未归档与已归档对话解析真实项目名并按 projectId 缓存', async () => {
  await withTempDir(async (dataDir) => {
    let metaCalls = 0
    const client = createFakeClient([
      makeConv('c-p1-a', { metadata: { projectId: 'proj-real-1' }, annotations: { archived: false } }),
      makeConv('c-p1-b', { metadata: { projectId: 'proj-real-1' }, annotations: { archived: true } }),
      makeConv('c-none', { metadata: { projectId: 'outside-of-project' } }),
    ])
    client.getConversationMetadata = async (convId) => {
      metaCalls += 1
      if (convId === 'c-p1-a' || convId === 'c-p1-b') {
        return {
          response: {
            conversationMetadata: {
              metadata: {
                workspaces: [
                  { workspaceFolderAbsoluteUri: 'file:///d:/work/%E9%A1%B9%E7%9B%AE%E6%96%87%E4%BB%B6%E5%A4%B9%E6%96%B9%E6%A1%88' },
                ],
              },
            },
          },
        }
      }
      return null
    }
    const manager = new ArchivedConversationsManager({ client, dataDir })

    const s1 = await manager.snapshot()
    assert.equal(metaCalls, 1, '同一 projectId 下的未归档与已归档对话应共享缓存只查一次 metadata')
    assert.equal(s1.unarchived.find(i => i.conversationId === 'c-p1-a').projectTitle, '项目文件夹方案')
    assert.equal(s1.archived.find(i => i.conversationId === 'c-p1-b').projectTitle, '项目文件夹方案')
    assert.equal(s1.unarchived.find(i => i.conversationId === 'c-p1-a').projectPath, 'd:/work/项目文件夹方案')
    assert.equal(s1.archived.find(i => i.conversationId === 'c-none').projectTitle, null)

    // 再次刷新命中缓存，不重复调用 metadata
    await manager.snapshot()
    assert.equal(metaCalls, 1)
  })
})
