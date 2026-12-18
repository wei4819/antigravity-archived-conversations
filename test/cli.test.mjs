import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runCli } from '../bin/cli.mjs'
import { ArchiveError } from '../lib/conversation-client.mjs'

function createFakeClient(initial = []) {
  const store = new Map(initial.map(c => [c.id, structuredClone(c)]))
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

test('CLI 覆盖 list（未归档/已归档/按天/日期筛选）、批量 archive、unarchive、trash、restore 与 purge(--confirm)', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-cli-test-'))
  const client = createFakeClient([
    {
      id: 'cli-conv-1',
      metadata: { createTime: '2026-12-10T00:00:00Z', projectId: 'proj-cli-1', rootConversationId: 'cli-conv-1' },
      annotations: { title: 'CLI Demo 1', archived: false },
      state: { summary: 'Demo 1', runState: 'RUN_STATE_IDLE', updateTime: new Date(2026, 11, 12, 10, 0).toISOString() },
    },
    {
      id: 'cli-conv-2',
      metadata: { createTime: '2026-12-10T00:00:00Z', projectId: 'proj-cli-1', rootConversationId: 'cli-conv-2' },
      annotations: { title: 'CLI Demo 2', archived: false },
      state: { summary: 'Demo 2', runState: 'RUN_STATE_IDLE', updateTime: new Date(2026, 11, 18, 15, 0).toISOString() },
    },
  ])
  const deps = { client, env: {} }

  try {
    const before = await runCli(['list', '--tab', 'unarchived', '--group', 'time', '--from', '2026-12-15', '--to', '2026-12-18', '--json', '--data-dir', tmpDir], deps)
    assert.equal(before.state.unarchived.length, 1)
    assert.equal(before.state.unarchived[0].conversationId, 'cli-conv-2')
    assert.equal(before.groups.unarchived[0].key, 'time:2026-12-18')

    // 批量归档两条未归档对话
    await runCli(['archive', 'cli-conv-1', 'cli-conv-2', '--data-dir', tmpDir], deps)
    const listed = await runCli(['list', '--json', '--data-dir', tmpDir], deps)
    assert.equal(listed.state.unarchived.length, 0)
    assert.equal(listed.state.archived.length, 2)
    assert.equal(listed.groups.archived[0].key, 'project:id:proj-cli-1', 'CLI list 默认应按项目分组')

    const trashed = await runCli(['trash', 'cli-conv-1', '--data-dir', tmpDir], deps)
    const entryId = trashed.state.trash[0].entryId
    assert.ok(entryId)

    // 缺少 --confirm 必须拒绝
    await assert.rejects(
      () => runCli(['purge', entryId, '--data-dir', tmpDir], deps),
      err => err instanceof ArchiveError && err.code === 'CONFIRMATION_REQUIRED',
    )

    // 还原并取消归档
    await runCli(['restore', entryId, '--data-dir', tmpDir], deps)
    const unarch = await runCli(['unarchive', 'cli-conv-2', '--data-dir', tmpDir], deps)
    assert.equal(unarch.state.unarchived.length, 1)

    // 再次移入并确认永久删除
    const trashed2 = await runCli(['trash', 'cli-conv-1', '--data-dir', tmpDir], deps)
    const entryId2 = trashed2.state.trash[0].entryId
    const purged = await runCli(['purge', '--confirm', entryId2, '--data-dir', tmpDir], deps)
    assert.equal(purged.state.trash.length, 0)
    assert.equal(client.store.has('cli-conv-1'), false)
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})
