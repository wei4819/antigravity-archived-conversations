#!/usr/bin/env node
/**
 * Antigravity 归档对话管理原生 CLI 入口（零外部依赖）。
 *
 * 自动读取 Antigravity 注入的 `ANTIGRAVITY_LS_ADDRESS`、`ANTIGRAVITY_CSRF_TOKEN`、
 * `ANTIGRAVITY_CONVERSATION_ID` 与 `${PLUGIN_DATA}`，调用官方原生 `product.v1.ConversationService`
 * 执行未归档/已归档/回收站列表、批量归档、取消归档、可恢复回收站与二次确认永久清理。
 *
 * 用法：
 *   node bin/cli.mjs list [--group project|time] [--project <id>] [--search <keyword>] [--tab unarchived|archived|trash|all] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--json]
 *   node bin/cli.mjs archive <conversationId...> [--json]
 *   node bin/cli.mjs unarchive <conversationId...> [--json]
 *   node bin/cli.mjs trash <conversationId...> [--json]
 *   node bin/cli.mjs restore <entryId...> [--json]
 *   node bin/cli.mjs purge --confirm <entryId...> [--json]
 */
import { ArchiveError, ConversationServiceClient, errorText } from '../lib/conversation-client.mjs'
import {
  blocksDestructive,
  computeGroups,
  filterByDateRange,
  filterItems,
  formatDate,
  formatProjectLabel,
} from '../lib/grouping.mjs'
import { ArchivedConversationsManager, resolveDataDir } from '../lib/manager.mjs'

export function parseCliArgs(argv) {
  const positionals = []
  const flags = {
    confirm: false,
    json: false,
    help: false,
    dataDir: undefined,
    project: undefined,
    search: undefined,
    from: undefined,
    to: undefined,
    group: 'project',
    tab: 'all',
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--confirm') flags.confirm = true
    else if (arg === '--json') flags.json = true
    else if (arg === '--help' || arg === '-h') flags.help = true
    else if (arg === '--data-dir') flags.dataDir = argv[++i]
    else if (arg.startsWith('--data-dir=')) flags.dataDir = arg.slice('--data-dir='.length)
    else if (arg === '--project') flags.project = argv[++i]
    else if (arg.startsWith('--project=')) flags.project = arg.slice('--project='.length)
    else if (arg === '--search' || arg === '-q') flags.search = argv[++i]
    else if (arg.startsWith('--search=')) flags.search = arg.slice('--search='.length)
    else if (arg === '--from') flags.from = argv[++i]
    else if (arg.startsWith('--from=')) flags.from = arg.slice('--from='.length)
    else if (arg === '--to') flags.to = argv[++i]
    else if (arg.startsWith('--to=')) flags.to = arg.slice('--to='.length)
    else if (arg === '--group') flags.group = argv[++i]
    else if (arg.startsWith('--group=')) flags.group = arg.slice('--group='.length)
    else if (arg === '--tab') flags.tab = argv[++i]
    else if (arg.startsWith('--tab=')) flags.tab = arg.slice('--tab='.length)
    else positionals.push(arg)
  }
  return { command: positionals[0] ?? 'help', args: positionals.slice(1), flags }
}

function formatReadableList(state, { groupMode, tab }) {
  const lines = []
  lines.push(`未归档：${state.unarchived.length} 项 | 已归档：${state.archived.length} 项 | 回收站：${state.trash.length} 项 | 分组：${groupMode === 'project' ? '按项目' : '按时间（按天）'}`)

  const renderSection = (title, items, sectionTab) => {
    lines.push('')
    lines.push(`=== ${title} (${items.length}) ===`)
    if (items.length === 0) {
      lines.push('  （空）')
      return
    }
    const groups = computeGroups(items, groupMode, sectionTab)
    for (const group of groups) {
      const idNote = groupMode === 'project' && group.projectId ? ` [${group.projectId}]` : ''
      lines.push(`[${group.label}${idNote}] (${group.items.length} 项)`)
      for (const item of group.items) {
        const name = item.displayTitle || '未命名对话'
        const proj = formatProjectLabel(item)
        const when = formatDate(item.updateTime ?? item.createTime)
        const badges = []
        if (item.isCurrent) badges.push('当前对话')
        if (item.running) badges.push('运行中')
        if (item.pinned) badges.push('已置顶')
        if (item.starred) badges.push('已星标')
        if (sectionTab !== 'unarchived' && blocksDestructive(item)) badges.push('受保护')
        const badgeText = badges.length > 0 ? ` {${badges.join(', ')}}` : ''
        const keyInfo = sectionTab === 'trash'
          ? `entryId=${item.entryId} | convId=${item.conversationId}`
          : `convId=${item.conversationId}`
        lines.push(`  - ${name}${badgeText}`)
        lines.push(`    ${keyInfo} | ${proj}${when ? ` | 最后会话 ${when}` : ''}`)
      }
    }
  }

  if (tab === 'all' || tab === 'unarchived') {
    renderSection('未归档对话', state.unarchived, 'unarchived')
  }
  if (tab === 'all' || tab === 'archived') {
    renderSection('已归档对话', state.archived, 'archived')
  }
  if (tab === 'all' || tab === 'trash') {
    renderSection('回收站', state.trash, 'trash')
  }
  return lines.join('\n')
}

export async function runCli(argv, deps = {}) {
  const { command, args, flags } = parseCliArgs(argv)
  if (flags.help || command === 'help') {
    return {
      ok: true,
      usage: [
        'Usage: node bin/cli.mjs <command> [args] [options]',
        '',
        'Commands:',
        '  list [options]                         列出未归档、已归档与回收站对话',
        '    --group project|time                 分组方式（默认 project；time 按天分组）',
        '    --tab unarchived|archived|trash|all  显示分类（默认 all）',
        '    --project <projectId>                仅筛选指定项目',
        '    --from <YYYY-MM-DD>                  按最后会话起始日期筛选',
        '    --to <YYYY-MM-DD>                    按最后会话结束日期筛选',
        '    --search <keyword>                   按标题/摘要/ID/项目筛选',
        '    --json                               输出结构化 JSON',
        '  archive <conversationId...>            调用原生 UpdateConversation 归档对话（支持批量）',
        '  unarchive <conversationId...>          调用原生 UpdateConversation 取消归档（支持批量）',
        '  trash <conversationId...>              移入插件可恢复回收站（支持批量）',
        '  restore <entryId...>                   从回收站还原到“已归档”（支持批量）',
        '  purge --confirm <entryId...>           调用原生 DeleteConversation 永久清理（支持批量）',
      ].join('\n'),
    }
  }

  if (flags.group !== 'time' && flags.group !== 'project') {
    throw new ArchiveError('INVALID_REQUEST', '--group 仅支持 time 或 project。')
  }
  if (!['all', 'unarchived', 'archived', 'trash'].includes(flags.tab)) {
    throw new ArchiveError('INVALID_REQUEST', '--tab 仅支持 all、unarchived、archived 或 trash。')
  }

  const env = deps.env ?? process.env
  const dataDir = resolveDataDir({ dataDir: flags.dataDir }, env)
  const client = deps.client ?? new ConversationServiceClient({
    address: env.AGY_ARCHIVED_LS_ADDRESS ?? env.ANTIGRAVITY_LS_ADDRESS,
    csrfToken: env.AGY_ARCHIVED_CSRF_TOKEN ?? env.ANTIGRAVITY_CSRF_TOKEN,
  })
  const manager = deps.manager ?? new ArchivedConversationsManager({
    client,
    dataDir,
    currentConversationId: env.ANTIGRAVITY_CONVERSATION_ID || null,
  })

  if (command === 'list') {
    const state = await manager.snapshot()
    const filterProject = typeof flags.project === 'string' && flags.project.trim() !== ''
      ? flags.project.trim()
      : null
    const dateRange = flags.from || flags.to ? { start: flags.from ?? null, end: flags.to ?? null } : null
    const applyFilters = (items, sectionTab) => {
      let out = filterProject ? items.filter(i => i.projectId === filterProject) : items
      if (dateRange) out = filterByDateRange(out, dateRange, sectionTab)
      if (flags.search) out = filterItems(out, flags.search)
      return out
    }
    const unarchived = applyFilters(state.unarchived, 'unarchived')
    const archived = applyFilters(state.archived, 'archived')
    const trash = applyFilters(state.trash, 'trash')
    const filteredState = { ...state, unarchived, archived, trash }
    const groups = {
      unarchived: computeGroups(unarchived, flags.group, 'unarchived'),
      archived: computeGroups(archived, flags.group, 'archived'),
      trash: computeGroups(trash, flags.group, 'trash'),
    }
    return {
      ok: true,
      state: filteredState,
      groups,
      text: formatReadableList(filteredState, { groupMode: flags.group, tab: flags.tab }),
      jsonMode: flags.json,
    }
  }

  if (command === 'archive') {
    if (args.length === 0) throw new ArchiveError('INVALID_REQUEST', 'archive 需要至少 1 个 conversationId。')
    const out = args.length === 1
      ? await manager.archiveConversation(args[0])
      : await manager.archiveMany(args)
    return { ok: true, ...out, jsonMode: flags.json }
  }

  if (command === 'unarchive') {
    if (args.length === 0) throw new ArchiveError('INVALID_REQUEST', 'unarchive 需要至少 1 个 conversationId。')
    const out = args.length === 1
      ? await manager.unarchive(args[0])
      : await manager.unarchiveMany(args)
    return { ok: true, ...out, jsonMode: flags.json }
  }

  if (command === 'trash') {
    if (args.length === 0) throw new ArchiveError('INVALID_REQUEST', 'trash 需要至少 1 个 conversationId。')
    const out = args.length === 1
      ? await manager.moveToTrash(args[0])
      : await manager.moveToTrashMany(args)
    return { ok: true, ...out, jsonMode: flags.json }
  }

  if (command === 'restore') {
    if (args.length === 0) throw new ArchiveError('INVALID_REQUEST', 'restore 需要至少 1 个 entryId。')
    const out = args.length === 1
      ? await manager.restoreFromTrash(args[0])
      : await manager.restoreFromTrashMany(args)
    return { ok: true, ...out, jsonMode: flags.json }
  }

  if (command === 'purge') {
    if (args.length === 0) throw new ArchiveError('INVALID_REQUEST', 'purge 需要至少 1 个 entryId。')
    if (!flags.confirm) {
      throw new ArchiveError('CONFIRMATION_REQUIRED', '永久清理必须显式传入 --confirm 参数。')
    }
    const out = args.length === 1
      ? await manager.purgeFromTrash(args[0], { confirm: true })
      : await manager.purgeFromTrashMany(args, { confirm: true })
    return { ok: true, ...out, jsonMode: flags.json }
  }

  throw new ArchiveError('INVALID_REQUEST', `未知命令：${command}`)
}

const isDirectRun = process.argv[1]
  && new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1').toLowerCase()
  === process.argv[1].replace(/\\/g, '/').toLowerCase()

if (isDirectRun) {
  runCli(process.argv.slice(2))
    .then((output) => {
      if (output.usage) {
        process.stdout.write(`${output.usage}\n`)
      } else if (!output.jsonMode && typeof output.text === 'string') {
        process.stdout.write(`${output.text}\n`)
      } else {
        const { text: _text, jsonMode: _jsonMode, ...serializable } = output
        process.stdout.write(`${JSON.stringify(serializable, null, 2)}\n`)
      }
    })
    .catch((error) => {
      const payload = error instanceof ArchiveError
        ? { ok: false, error: { code: error.code, message: error.message } }
        : { ok: false, error: { code: 'INTERNAL', message: errorText(error) } }
      process.stderr.write(`${JSON.stringify(payload, null, 2)}\n`)
      process.exit(1)
    })
}
