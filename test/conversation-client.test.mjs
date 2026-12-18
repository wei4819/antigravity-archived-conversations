import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {
  ArchiveError,
  ConversationServiceClient,
  extractProjectInfoFromMetadata,
  normalizeLsBaseUrl,
  parseWorkspaceUri,
} from '../lib/conversation-client.mjs'

async function startMockServer(handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks).toString('utf8')
    const body = raw ? JSON.parse(raw) : {}
    await handler(req, res, body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  return {
    hostPort: `127.0.0.1:${address.port}`,
    close: () => new Promise(resolve => server.close(resolve)),
  }
}

test('normalizeLsBaseUrl 规范化地址并拒绝非法输入', () => {
  assert.equal(normalizeLsBaseUrl('localhost:57127'), 'http://localhost:57127')
  assert.equal(normalizeLsBaseUrl('http://127.0.0.1:5387/'), 'http://127.0.0.1:5387')
  assert.equal(normalizeLsBaseUrl(''), null)
  assert.equal(normalizeLsBaseUrl(undefined), null)
  assert.throws(() => normalizeLsBaseUrl('ftp://localhost:5387'), err => err instanceof ArchiveError && err.code === 'INVALID_REQUEST')
})

test('ConversationServiceClient 发送标准 Connect 头并支持分页拉取', async () => {
  const seen = []
  const mock = await startMockServer((req, res, body) => {
    seen.push({
      url: req.url,
      method: req.method,
      connect: req.headers['connect-protocol-version'],
      csrf: req.headers['x-antigravity-csrf-token'],
      body,
    })
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/product.v1.ConversationService/ListConversations') {
      if (!body.pageToken) {
        res.end(JSON.stringify({
          conversations: [{ id: 'c-1', annotations: { archived: true } }],
          nextPageToken: 'tok-2',
        }))
      } else {
        res.end(JSON.stringify({
          conversations: [
            { id: 'c-1', annotations: { archived: true } }, // 重复项应去重
            { id: 'c-2', annotations: { archived: true } },
          ],
          nextPageToken: '',
        }))
      }
      return
    }
    if (req.url === '/product.v1.ConversationService/GetConversation') {
      if (body.conversationId === 'missing') {
        res.statusCode = 404
        res.end(JSON.stringify({ code: 'not_found', message: 'not found' }))
        return
      }
      res.end(JSON.stringify({ id: body.conversationId, annotations: { archived: true } }))
      return
    }
    if (req.url === '/product.v1.ConversationService/UpdateConversation') {
      res.end(JSON.stringify({ id: body.conversationId, annotations: body.annotations }))
      return
    }
    if (req.url === '/product.v1.ConversationService/DeleteConversation') {
      res.end('{}')
      return
    }
    res.statusCode = 404
    res.end('{}')
  })

  try {
    const client = new ConversationServiceClient({
      address: mock.hostPort,
      csrfToken: 'secret-csrf-test',
    })

    const all = await client.listAllConversations({ includeArchived: true, parentConversationId: '' })
    assert.deepEqual(all.map(c => c.id), ['c-1', 'c-2'])
    assert.equal(seen[0].connect, '1')
    assert.equal(seen[0].csrf, 'secret-csrf-test')
    assert.equal(seen[0].body.includeArchived, true)
    assert.equal(seen[0].body.parentConversationId, '')

    const found = await client.getConversation('c-1')
    assert.equal(found.id, 'c-1')
    assert.equal(await client.getConversation('missing'), null)

    const updated = await client.updateConversation('c-1', { archived: false })
    assert.equal(updated.annotations.archived, false)

    const deleted = await client.deleteConversation('c-2')
    assert.equal(deleted.conversationId, 'c-2')
  } finally {
    await mock.close()
  }
})

test('ConversationServiceClient 正确映射未配置与未授权错误', async () => {
  const unconfigured = new ConversationServiceClient({ address: '', csrfToken: '' })
  await assert.rejects(
    () => unconfigured.listConversations(),
    err => err instanceof ArchiveError && err.code === 'NOT_CONFIGURED',
  )

  const mock = await startMockServer((req, res) => {
    res.statusCode = 403
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ code: 'permission_denied', message: 'bad csrf' }))
  })
  try {
    const client = new ConversationServiceClient({ address: mock.hostPort, csrfToken: 'wrong' })
    await assert.rejects(
      () => client.listConversations(),
      err => err instanceof ArchiveError && err.code === 'UNAUTHORIZED',
    )
  } finally {
    await mock.close()
  }
})

test('parseWorkspaceUri 与 extractProjectInfoFromMetadata 正确解析中文与跨平台工作区项目名', () => {
  assert.deepEqual(
    parseWorkspaceUri('file:///d%3A/workspace/projects/%E9%A1%B9%E7%9B%AE%E6%96%87%E4%BB%B6%E5%A4%B9%E6%96%B9%E6%A1%88'),
    { name: '项目文件夹方案', path: 'd:/workspace/projects/项目文件夹方案' },
  )
  assert.deepEqual(
    parseWorkspaceUri('file:///d:/workspace/%E5%AF%B9%E8%AF%9D%E5%BD%92%E6%A1%A3-antigravity/'),
    { name: '对话归档-antigravity', path: 'd:/workspace/对话归档-antigravity' },
  )
  assert.deepEqual(
    parseWorkspaceUri('file:///Users/dev/repos/my-app'),
    { name: 'my-app', path: '/Users/dev/repos/my-app' },
  )
  assert.equal(parseWorkspaceUri(''), null)

  assert.deepEqual(
    extractProjectInfoFromMetadata({
      response: {
        conversationMetadata: {
          metadata: {
            workspaces: [
              { workspaceFolderAbsoluteUri: 'file:///d:/workspace/projects/%E9%A1%B9%E7%9B%AE%E6%96%87%E4%BB%B6%E5%A4%B9%E6%96%B9%E6%A1%88' },
            ],
            workspaceUris: [
              'file:///d%3A/workspace/projects/%E9%A1%B9%E7%9B%AE%E6%96%87%E4%BB%B6%E5%A4%B9%E6%96%B9%E6%A1%88',
            ],
          },
        },
      },
    }),
    { name: '项目文件夹方案', path: 'd:/workspace/projects/项目文件夹方案' },
  )
  assert.equal(
    extractProjectInfoFromMetadata({ response: { conversationMetadata: { metadata: { workspaces: [], workspaceUris: [] } } } }),
    null,
  )
})
