/**
 * Antigravity 原生 UI Sidecar 入口（仅由 Antigravity 宿主拉起，运行于侧边辅助面板内）。
 */
import { SidecarApp, Response } from 'sidecar_sdk'
import { ConversationServiceClient } from '../../lib/conversation-client.mjs'
import { ArchivedConversationsManager, resolveDataDir } from '../../lib/manager.mjs'
import { registerSidecarRoutes } from './routes.mjs'

async function main() {
  const app = new SidecarApp()
  let activeConversationId = app.config.conversationId || process.env.ANTIGRAVITY_CONVERSATION_ID || null

  const client = new ConversationServiceClient({
    address: process.env.ANTIGRAVITY_LS_ADDRESS,
    csrfToken: process.env.ANTIGRAVITY_CSRF_TOKEN,
  })
  const manager = new ArchivedConversationsManager({
    client,
    dataDir: resolveDataDir(),
    currentConversationId: () => activeConversationId,
  })

  await registerSidecarRoutes(app, {
    manager,
    Response,
    setActiveConversationId: (id) => { activeConversationId = id },
    log: (msg) => console.log(`[archived-conversations-sidecar] ${msg}`),
  })

  await app.run()
}

main().catch((error) => {
  console.error('[archived-conversations-sidecar] fatal:', error)
  process.exit(1)
})
