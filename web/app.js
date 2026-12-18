/**
 * Antigravity 归档对话原生 Sidecar UI 前端（经典非 module 脚本，零外部依赖）。
 * 通过 /preload.js 提供的 window.sidecar.fetch 与同源 Sidecar 后端通信，
 * 底层全部调用 Antigravity 原生 ConversationService，界面仅在 Antigravity 侧边栏内渲染。
 */
(() => {
'use strict'

const {
  blocksDestructive,
  computeDatePresetRange,
  computeGroups,
  computeMonthRange,
  computeYearRange,
  daysInMonth,
  filterByDateRange,
  filterItems,
  formatDate,
  formatProjectLabel,
  formatTimeOfDay,
  parseLocalDayKey,
  toLocalDayKey,
} = window.__AAC_GROUPING__ || {}

const SVG_NS = 'http://www.w3.org/2000/svg'
const HAS_NATIVE_POPOVER = typeof HTMLElement !== 'undefined' && Object.prototype.hasOwnProperty.call(HTMLElement.prototype, 'popover')

// 根据 Antigravity 宿主推送的 --background 同步 :root[data-theme]，保持原生控件深浅色一致
function syncThemeFromBackground() {
  const probe = document.createElement('span')
  probe.style.cssText = 'position:absolute;visibility:hidden;color:var(--background, #ffffff)'
  document.documentElement.appendChild(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  const nums = (color.match(/[\d.]+/g) || []).map(Number)
  if (nums.length < 3) return
  const scale = color.startsWith('color(') ? 1 : 255
  const [r, g, b] = nums.slice(0, 3).map(v => v / scale)
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const theme = lum < 0.5 ? 'dark' : 'light'
  if (document.documentElement.dataset.theme !== theme) {
    document.documentElement.dataset.theme = theme
  }
}

syncThemeFromBackground()
new MutationObserver(() => {
  syncThemeFromBackground()
}).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
window.addEventListener('message', (event) => {
  if (event.data?.type === 'theme-change') {
    setTimeout(syncThemeFromBackground, 0)
  }
})

const zh = {
  title: '归档对话',
  subtitle: '通过 Antigravity 原生 ConversationService 统一管理未归档、已归档与回收站会话，操作与原生归档状态实时同步。',
  refresh: '刷新',
  refreshing: '正在刷新…',
  stoppedTitle: '本地服务已关闭',
  stoppedHint: '你可以安全关闭此标签页；下次需要时在对话中让助手打开界面即可。',
  langToggle: 'EN',
  langLabel: '切换为英文界面',
  loading: '正在读取对话列表…',
  loadFailed: '无法读取对话列表',
  retry: '重试',
  'search.label': '筛选对话',
  'search.placeholder': '按标题、摘要、项目或 ID 筛选…',
  'search.clear': '清空筛选',
  'search.emptyTitle': '没有匹配的对话',
  'search.emptyHint': '尝试换一个关键词、调整日期范围，或清空筛选条件。',
  'tabs.label': '会话分类',
  'tab.unarchived': '未归档 {count}',
  'tab.archived': '已归档 {count}',
  'tab.trash': '回收站 {count}',
  'group.mode.label': '分类方式',
  'group.time': '按时间',
  'group.project': '按项目',
  'group.count': '{count} 项',
  'group.expand': '展开分组：{label}',
  'group.collapse': '折叠分组：{label}',
  'group.selected': '已选 {count}',
  'group.blocked': '其中 {count} 项受保护',
  'group.selectedBlocked': '已选 {selected} · {blocked} 项受保护',
  'select.item': '选择对话：{title}',
  'select.group': '选择分组：{label}',
  'select.all': '全选当前列表',
  'select.summary': '已选 {selected} / {total}',
  'select.clear': '清除选择',
  'batch.label': '批量操作',
  'empty.unarchived.title': '没有未归档的对话',
  'empty.unarchived.hint': '所有顶层对话均已归档，新建对话后会出现在这里。',
  'empty.archived.title': '还没有已归档的对话',
  'empty.archived.hint': '在“未归档”中勾选对话并归档，或在 Antigravity 侧栏归档后会出现在这里。',
  'empty.trash.title': '回收站是空的',
  'empty.trash.hint': '移入回收站的对话仍保留在 Antigravity 原生归档状态中，直到你还原或永久清理。',
  untitled: '未命名对话',
  'meta.updated': '最后会话 {time}',
  'badge.running': '运行中',
  'badge.cancelling': '取消中',
  'badge.current': '当前对话',
  'badge.pinned': '已置顶',
  'badge.starred': '已星标',
  'hint.running': '该对话仍在运行或取消中，请等待结束后再移入回收站或永久清理。',
  'hint.current': '不能对当前正在使用的对话执行移入回收站或永久清理。',
  'hint.batchBlocked': '所选中有 {count} 个对话正在运行或为当前对话，请取消勾选后再试。',
  'action.toTrash': '移入回收站',
  'action.purge': '永久清理',
  'action.batchArchive': '归档所选',
  'action.batchUnarchive': '取消归档',
  'action.batchTrash': '移入回收站',
  'action.batchRecover': '还原',
  'action.batchPurge': '永久清理',
  working: '处理中…',
  cancel: '取消',
  'notice.dismiss': '关闭提示',
  'toast.batchArchived': '已归档 {count} 个对话，并与 Antigravity 原生状态同步。',
  'toast.batchUnarchived': '已取消归档 {count} 个对话。',
  'toast.batchTrashed': '已将 {count} 个对话移入回收站。',
  'toast.batchRecovered': '已还原 {count} 个对话。',
  'toast.batchPurged': '已永久清理 {count} 个对话。',
  'toast.batchPartial': '已处理 {succeeded} 项，{failed} 项失败：{reason}。失败项仍保持选中。',
  'toast.batchAllFailed': '{failed} 项均未处理：{reason}。仍保持选中。',
  'confirm.trash.title': '移入回收站？',
  'confirm.trash.desc': '对话将从“已归档”列表移至插件回收站，原生归档记录保持不变，不会删除任何历史内容；你可随时还原，或在回收站中二次确认永久清理。',
  'confirm.purge.title': '永久清理这个对话？',
  'confirm.purge.desc': '将调用 Antigravity 原生 DeleteConversation 永久删除该对话及其全部记录。此操作不可撤销。',
  'confirm.purge.ack': '我确认要永久删除这个对话（操作不可恢复）',
  'confirm.target': '目标对话',
  'confirm.batchTrash.title': '将 {count} 个对话移入回收站？',
  'confirm.batchTrash.desc': '所选对话将从“已归档”列表移至插件回收站，原生归档记录保持不变，可随时还原。每项独立处理，失败项保持原状。',
  'confirm.batchPurge.title': '永久清理 {count} 个对话？',
  'confirm.batchPurge.desc': '将逐项调用 Antigravity 原生 DeleteConversation 永久删除这 {count} 个对话及其全部记录。此操作不可撤销。',
  'confirm.batchPurge.ack': '我确认要永久删除所选 {count} 个对话（操作不可恢复）',
  'confirm.targetMany': '目标：{count} 个对话',
  'action.openChat': '在 Antigravity 中打开对话：{title}',
  'cal.ariaLabel': '日期范围筛选器',
  'cal.preset.all': '全部日期',
  'cal.preset.today': '今天',
  'cal.preset.yesterday': '昨天',
  'cal.preset.last7': '近 7 天',
  'cal.preset.last30': '近 30 天',
  'cal.preset.thisMonth': '本月',
  'cal.preset.lastMonth': '上月',
  'cal.preset.thisYear': '今年',
  'cal.preset.custom': '自定义',
  'cal.prevMonth': '上个月',
  'cal.nextMonth': '下个月',
  'cal.prevYear': '上一年',
  'cal.nextYear': '下一年',
  'cal.prevDecade': '前 12 年',
  'cal.nextDecade': '后 12 年',
  'cal.pickYearHint': '点击按年选择',
  'cal.pickMonthHint': '点击按月选择',
  'cal.backToDays': '返回日历',
  'cal.selectWholeYear': '选择 {year} 全年',
  'cal.summaryAll': '全部日期（显示所有会话）',
  'cal.pickEndHint': '已选 {start}，可再点一天构成连续范围',
  'cal.reset': '重置',
  'cal.done': '完成',
  'cal.clearFilter': '清除日期筛选',
  'cal.chipEdit': '调整日期筛选',
  'footer.note': '未归档、已归档、取消归档与永久清理均直接调用 Antigravity 原生 ConversationService；不含子代理对话。',
  'footer.updated': '上次刷新：{time}',
  'error.NETWORK': '无法连接到归档对话面板后台，请关闭后重新打开面板或稍后重试。',
  'error.UNAUTHORIZED': '面板会话校验失败，请重新打开归档对话面板。',
  'error.unknown': '操作失败，请稍后重试。',
}

const en = {
  title: 'Archived chats',
  subtitle: 'Manage unarchived, archived, and trashed Antigravity conversations via the native ConversationService API.',
  refresh: 'Refresh',
  refreshing: 'Refreshing…',
  stoppedTitle: 'Local server stopped',
  stoppedHint: 'You can close this tab now and ask your assistant to reopen the panel anytime.',
  langToggle: '中文',
  langLabel: 'Switch to Chinese UI',
  loading: 'Loading conversations…',
  loadFailed: 'Couldn’t load conversations',
  retry: 'Try again',
  'search.label': 'Filter conversations',
  'search.placeholder': 'Filter by title, summary, project, or ID…',
  'search.clear': 'Clear filter',
  'search.emptyTitle': 'No matching conversations',
  'search.emptyHint': 'Try another keyword, adjust the date range, or clear the filters.',
  'tabs.label': 'Conversation views',
  'tab.unarchived': 'Unarchived {count}',
  'tab.archived': 'Archived {count}',
  'tab.trash': 'Trash {count}',
  'group.mode.label': 'Group by',
  'group.time': 'By time',
  'group.project': 'By project',
  'group.count': '{count} items',
  'group.expand': 'Expand group: {label}',
  'group.collapse': 'Collapse group: {label}',
  'group.selected': '{count} selected',
  'group.blocked': '{count} protected',
  'group.selectedBlocked': '{selected} selected · {blocked} protected',
  'select.item': 'Select conversation: {title}',
  'select.group': 'Select group: {label}',
  'select.all': 'Select all',
  'select.summary': '{selected} of {total} selected',
  'select.clear': 'Clear selection',
  'batch.label': 'Bulk actions',
  'empty.unarchived.title': 'No unarchived conversations',
  'empty.unarchived.hint': 'All top-level conversations are archived. New conversations will appear here.',
  'empty.archived.title': 'No archived conversations yet',
  'empty.archived.hint': 'Archive conversations from Unarchived or the Antigravity sidebar to see them here.',
  'empty.trash.title': 'Trash is empty',
  'empty.trash.hint': 'Conversations moved to Trash remain archived natively until you restore or permanently delete them.',
  untitled: 'Untitled conversation',
  'meta.updated': 'Last active {time}',
  'badge.running': 'Running',
  'badge.cancelling': 'Cancelling',
  'badge.current': 'Current chat',
  'badge.pinned': 'Pinned',
  'badge.starred': 'Starred',
  'hint.running': 'This conversation is still running or cancelling. Wait for it to finish before moving to Trash or deleting.',
  'hint.current': 'The active conversation cannot be moved to Trash or permanently deleted.',
  'hint.batchBlocked': '{count} selected conversations are running or currently active. Uncheck them and try again.',
  'action.toTrash': 'Move to Trash',
  'action.purge': 'Permanently delete',
  'action.batchArchive': 'Archive selected',
  'action.batchUnarchive': 'Unarchive',
  'action.batchTrash': 'Move to Trash',
  'action.batchRecover': 'Restore',
  'action.batchPurge': 'Permanently delete',
  working: 'Working…',
  cancel: 'Cancel',
  'notice.dismiss': 'Dismiss notice',
  'toast.batchArchived': 'Archived {count} conversations (synced natively).',
  'toast.batchUnarchived': 'Unarchived {count} conversations.',
  'toast.batchTrashed': 'Moved {count} conversations to Trash.',
  'toast.batchRecovered': 'Restored {count} conversations.',
  'toast.batchPurged': 'Permanently deleted {count} conversations.',
  'toast.batchPartial': 'Processed {succeeded}; {failed} failed: {reason}. Failed items remain selected.',
  'toast.batchAllFailed': 'No items were processed; {failed} failed: {reason}. They remain selected.',
  'confirm.trash.title': 'Move to Trash?',
  'confirm.trash.desc': 'This conversation moves from Archived to this plugin’s Trash while staying archived natively so you can restore it anytime.',
  'confirm.purge.title': 'Permanently delete this conversation?',
  'confirm.purge.desc': 'This calls Antigravity’s native DeleteConversation API to permanently delete the conversation and all its contents. This cannot be undone.',
  'confirm.purge.ack': 'I understand this permanently deletes this conversation and cannot be undone',
  'confirm.target': 'Target conversation',
  'confirm.batchTrash.title': 'Move {count} conversations to Trash?',
  'confirm.batchTrash.desc': 'The selected conversations move from Archived to Trash while staying archived natively. Items are processed independently.',
  'confirm.batchPurge.title': 'Permanently delete {count} conversations?',
  'confirm.batchPurge.desc': 'This calls Antigravity’s native DeleteConversation API for each of these {count} conversations. This cannot be undone.',
  'confirm.batchPurge.ack': 'I understand this permanently deletes the {count} selected conversations and cannot be undone',
  'confirm.targetMany': 'Targets: {count} conversations',
  'action.openChat': 'Open conversation in Antigravity: {title}',
  'cal.ariaLabel': 'Date range filter',
  'cal.preset.all': 'All dates',
  'cal.preset.today': 'Today',
  'cal.preset.yesterday': 'Yesterday',
  'cal.preset.last7': 'Last 7 days',
  'cal.preset.last30': 'Last 30 days',
  'cal.preset.thisMonth': 'This month',
  'cal.preset.lastMonth': 'Last month',
  'cal.preset.thisYear': 'This year',
  'cal.preset.custom': 'Custom',
  'cal.prevMonth': 'Previous month',
  'cal.nextMonth': 'Next month',
  'cal.prevYear': 'Previous year',
  'cal.nextYear': 'Next year',
  'cal.prevDecade': 'Previous 12 years',
  'cal.nextDecade': 'Next 12 years',
  'cal.pickYearHint': 'Select by year',
  'cal.pickMonthHint': 'Select by month',
  'cal.backToDays': 'Back to calendar',
  'cal.selectWholeYear': 'Select all of {year}',
  'cal.summaryAll': 'All dates (showing all chats)',
  'cal.pickEndHint': 'Selected {start}; pick another day for a range',
  'cal.reset': 'Reset',
  'cal.done': 'Done',
  'cal.clearFilter': 'Clear date filter',
  'cal.chipEdit': 'Edit date filter',
  'footer.note': 'Unarchived, archived, unarchiving, and deletion call Antigravity’s native ConversationService; hidden subagents are excluded.',
  'footer.updated': 'Last refreshed: {time}',
  'error.NETWORK': 'Couldn’t reach the sidecar backend. Reopen the panel or try again.',
  'error.UNAUTHORIZED': 'Session check failed. Please reopen the Archived Chats panel.',
  'error.unknown': 'Something went wrong. Please try again.',
}

const initNow = new Date()

const state = {
  lang: navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en',
  data: null,
  status: 'loading', // loading | refreshing | ready | error | stopped
  loadError: null,
  tab: 'unarchived',
  groupMode: 'project',
  query: '',
  expandedGroups: new Set(),
  selected: new Set(),
  busy: null,
  toast: null,
  toastTimer: null,
  confirm: null,
  dateFilter: { preset: 'all', start: null, end: null, granularity: 'all', year: null, monthIndex: null },
  calendarOpen: false,
  calView: 'days', // days | months | years
  calRightYear: initNow.getFullYear(),
  calRightMonth: initNow.getMonth(),
  calPickerYear: initNow.getFullYear(),
  calDecadeStart: initNow.getFullYear() - 11,
  calDraftStart: null,
  calHoverDay: null,
  groupContext: { mode: 'project', tab: 'unarchived' },
}

let calWasOpenAtPointerDown = false

function t(key, vars = {}) {
  const dict = state.lang === 'en' ? en : zh
  const template = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name) => (
    vars[name] !== undefined && vars[name] !== null ? String(vars[name]) : ''
  ))
}

function itemKeyFor(tab, item) {
  return tab === 'trash' ? item.entryId : item.conversationId
}

function localizeError(error) {
  const code = error && typeof error.code === 'string' ? error.code : ''
  if (code === 'NETWORK' || code === 'UNAUTHORIZED') return t(`error.${code}`)
  if (error && typeof error.message === 'string' && error.message.trim() !== '') return error.message.trim()
  return t('error.unknown')
}

function describeBatchOutcome(action, result) {
  const keyMap = {
    archive: 'toast.batchArchived',
    unarchive: 'toast.batchUnarchived',
    trash: 'toast.batchTrashed',
    recover: 'toast.batchRecovered',
    purge: 'toast.batchPurged',
  }
  if (result.failed.length === 0) {
    return { kind: 'success', text: t(keyMap[action], { count: result.succeeded.length }) }
  }
  const first = result.failed[0]
  const reason = localizeError({ code: first.code, message: first.message })
  if (result.succeeded.length === 0) {
    return { kind: 'error', text: t('toast.batchAllFailed', { failed: result.failed.length, reason }) }
  }
  return {
    kind: 'error',
    text: t('toast.batchPartial', {
      succeeded: result.succeeded.length,
      failed: result.failed.length,
      reason,
    }),
  }
}

async function apiPost(path, body = {}) {
  const fetcher = typeof window.sidecar?.fetch === 'function'
    ? window.sidecar.fetch.bind(window.sidecar)
    : fetch
  const payloadBody = {
    ...body,
    currentConversationId: window.sidecar?.conversationId || null,
  }
  let res
  try {
    res = await fetcher(path, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(payloadBody),
    })
  } catch (error) {
    const err = new Error(error?.message ?? 'Network error')
    err.code = 'NETWORK'
    throw err
  }
  const payload = await res.json().catch(() => null)
  if (!res.ok || !payload || payload.ok !== true) {
    const err = new Error(payload?.error?.message ?? payload?.error ?? `HTTP ${res.status}`)
    err.code = payload?.error?.code ?? (res.status === 401 || res.status === 403 ? 'UNAUTHORIZED' : 'INTERNAL')
    throw err
  }
  return payload
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'className') node.className = value
    else if (key === 'text') node.textContent = value
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value)
    } else if (key === 'checked' || key === 'disabled' || key === 'indeterminate' || key === 'value') {
      node[key] = value
    } else if (value === true) {
      node.setAttribute(key, '')
    } else {
      node.setAttribute(key, String(value))
    }
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue
    node.append(typeof child === 'string' ? document.createTextNode(child) : child)
  }
  return node
}

function svgIcon(paths, size = 16, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '1.7')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  if (className) svg.setAttribute('class', className)
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path')
    p.setAttribute('d', d)
    svg.appendChild(p)
  }
  return svg
}

const ICONS = {
  archive: size => svgIcon(['M4 8h16v11.5H4z', 'M3 4.5h18V8H3z', 'M9.5 12h5'], size),
  inbox: size => svgIcon(['M4 13h4.5l1.5 2.5h4l1.5-2.5H20', 'M5 5h14l1 8v6H4v-6l1-8z'], size),
  trash: size => svgIcon(['M4 7h16', 'M9 7V4.5h6V7', 'M6.5 7l1 12.5h9L18 7', 'M10 11v5M14 11v5'], size),
  restore: size => svgIcon(['M4.5 10a8 8 0 1 1 2.1 7.4', 'M4 5.5V10h4.5'], size),
  refresh: size => svgIcon(['M19.5 10A8 8 0 1 0 19 15', 'M20 4.5V10h-5'], size),
  close: size => svgIcon(['M6 6l12 12M18 6L6 18'], size),
  chevron: () => svgIcon(['M9 5.5l6.5 6.5L9 18.5'], 14, 'aac-chevron'),
  chevronLeft: size => svgIcon(['M15 6l-6 6 6 6'], size),
  chevronRight: size => svgIcon(['M9 6l6 6-6 6'], size),
  check: size => svgIcon(['M5 12.5l4.5 4.5L19 7.5'], size),
  calendar: size => svgIcon(['M4 7h16v13H4z', 'M4 11h16', 'M8 4v3M16 4v3'], size),
  power: size => svgIcon(['M12 3v9', 'M6.3 6.6a8 8 0 1 0 11.4 0'], size),
}

function pushToast(kind, text) {
  if (state.toastTimer) clearTimeout(state.toastTimer)
  state.toast = { kind, text }
  state.toastTimer = setTimeout(() => {
    state.toast = null
    state.toastTimer = null
    render()
  }, kind === 'error' ? 8000 : 5000)
  render()
}

function currentRawItems() {
  if (!state.data) return []
  if (state.tab === 'unarchived') return state.data.unarchived || []
  if (state.tab === 'archived') return state.data.archived || []
  return state.data.trash || []
}

function hasActiveDateFilter() {
  return Boolean(state.dateFilter.start || state.dateFilter.end)
}

function currentVisibleItems() {
  let items = currentRawItems()
  if (state.groupMode === 'time' && hasActiveDateFilter()) {
    items = filterByDateRange(items, state.dateFilter, state.tab)
  }
  return filterItems(items, state.query)
}

function pruneSelectionAndGroups() {
  if (!state.data) return
  const visibleItems = currentVisibleItems()
  const valid = new Set(visibleItems.map(item => itemKeyFor(state.tab, item)))
  for (const id of [...state.selected]) {
    if (!valid.has(id)) state.selected.delete(id)
  }
  const prev = state.groupContext
  if (prev.mode !== state.groupMode || prev.tab !== state.tab) {
    // 切换标签页或分类方式时，所有分组恢复默认折叠
    state.expandedGroups = new Set()
  }
  state.groupContext = { mode: state.groupMode, tab: state.tab }
}

function applyServerState(nextState) {
  state.data = nextState
  state.status = 'ready'
  state.loadError = null
  pruneSelectionAndGroups()
  render()
}

async function refreshState() {
  if (state.busy !== null) return
  state.status = state.data ? 'refreshing' : 'loading'
  state.loadError = null
  render()
  try {
    const payload = await apiPost('/api/state', {})
    applyServerState(payload.state)
  } catch (error) {
    const message = localizeError(error)
    if (state.data) {
      state.status = 'ready'
      pushToast('error', message)
    } else {
      state.status = 'error'
      state.loadError = message
      render()
    }
  }
}

async function handleBatchArchive(ids) {
  if (state.busy !== null || ids.length === 0) return
  state.busy = 'batch:archive'
  state.toast = null
  render()
  try {
    const payload = await apiPost('/api/unarchived/archive', { conversationIds: ids })
    applyServerState(payload.state)
    const outcome = describeBatchOutcome('archive', payload.result)
    state.selected = new Set(payload.result.failed.map(item => item.id))
    pushToast(outcome.kind, outcome.text)
  } catch (error) {
    pushToast('error', localizeError(error))
  } finally {
    state.busy = null
    render()
  }
}

async function handleBatchUnarchive(ids) {
  if (state.busy !== null || ids.length === 0) return
  state.busy = 'batch:unarchive'
  state.toast = null
  render()
  try {
    const payload = await apiPost('/api/archived/unarchive', { conversationIds: ids })
    applyServerState(payload.state)
    const outcome = describeBatchOutcome('unarchive', payload.result)
    state.selected = new Set(payload.result.failed.map(item => item.id))
    pushToast(outcome.kind, outcome.text)
  } catch (error) {
    pushToast('error', localizeError(error))
  } finally {
    state.busy = null
    render()
  }
}

async function handleBatchRecover(ids) {
  if (state.busy !== null || ids.length === 0) return
  state.busy = 'batch:recover'
  state.toast = null
  render()
  try {
    const payload = await apiPost('/api/trash/restore', { entryIds: ids })
    applyServerState(payload.state)
    const outcome = describeBatchOutcome('recover', payload.result)
    state.selected = new Set(payload.result.failed.map(item => item.id))
    pushToast(outcome.kind, outcome.text)
  } catch (error) {
    pushToast('error', localizeError(error))
  } finally {
    state.busy = null
    render()
  }
}

async function submitConfirm() {
  const modal = state.confirm
  if (!modal || state.busy !== null) return
  const purge = modal.kind === 'purge-batch'
  if (purge && !modal.ack) return

  modal.error = null
  state.busy = purge ? 'batch:purge' : 'batch:trash'
  renderDialog()

  try {
    let outcome
    if (purge) {
      const entryIds = modal.items.map(item => item.entryId)
      const payload = await apiPost('/api/trash/purge', { entryIds, confirm: true })
      applyServerState(payload.state)
      outcome = describeBatchOutcome('purge', payload.result)
      state.selected = new Set(payload.result.failed.map(item => item.id))
    } else {
      const conversationIds = modal.items.map(item => item.conversationId)
      const payload = await apiPost('/api/trash/move', { conversationIds })
      applyServerState(payload.state)
      outcome = describeBatchOutcome('trash', payload.result)
      const failedIds = new Set(payload.result.failed.map(item => item.id))
      state.selected = failedIds
      if (failedIds.size === 0) {
        state.tab = 'trash'
        state.selected = new Set()
        pruneSelectionAndGroups()
      }
    }
    closeConfirmDialog()
    pushToast(outcome.kind, outcome.text)
  } catch (error) {
    modal.error = localizeError(error)
    renderDialog()
  } finally {
    state.busy = null
    render()
    renderDialog()
  }
}

// ================= Compact Graphical Calendar Popover =================

const calendarPopoverEl = document.getElementById('calendar-popover')

function isCalendarOpen() {
  if (!calendarPopoverEl) return false
  if (HAS_NATIVE_POPOVER) {
    try {
      return calendarPopoverEl.matches(':popover-open')
    } catch {
      return state.calendarOpen
    }
  }
  return calendarPopoverEl.dataset.fallbackOpen === 'true'
}

function syncTriggerAriaExpanded() {
  const trigger = document.getElementById('aac-time-trigger')
  if (trigger) trigger.setAttribute('aria-expanded', state.calendarOpen ? 'true' : 'false')
}

function openCalendarPopover() {
  if (!calendarPopoverEl) return
  state.calView = 'days'
  state.calDraftStart = null
  state.calHoverDay = null
  const today = new Date()
  if (state.dateFilter.end) {
    const endDate = parseLocalDayKey(state.dateFilter.end)
    if (endDate) {
      state.calRightYear = endDate.getFullYear()
      state.calRightMonth = endDate.getMonth()
    }
  } else {
    state.calRightYear = today.getFullYear()
    state.calRightMonth = today.getMonth()
  }
  renderCalendarPopover()
  if (HAS_NATIVE_POPOVER) {
    if (!isCalendarOpen()) calendarPopoverEl.showPopover()
  } else {
    calendarPopoverEl.dataset.fallbackOpen = 'true'
  }
  state.calendarOpen = true
  syncTriggerAriaExpanded()
}

function closeCalendarPopover() {
  if (!calendarPopoverEl) return
  state.calDraftStart = null
  state.calHoverDay = null
  if (HAS_NATIVE_POPOVER) {
    if (isCalendarOpen()) calendarPopoverEl.hidePopover()
  } else {
    delete calendarPopoverEl.dataset.fallbackOpen
  }
  state.calendarOpen = false
  syncTriggerAriaExpanded()
}

if (calendarPopoverEl) {
  calendarPopoverEl.addEventListener('toggle', (event) => {
    state.calendarOpen = event.newState === 'open'
    if (!state.calendarOpen) {
      state.calDraftStart = null
      state.calHoverDay = null
    }
    syncTriggerAriaExpanded()
  })

  if (!HAS_NATIVE_POPOVER) {
    document.addEventListener('pointerdown', (event) => {
      if (!state.calendarOpen) return
      const target = event.target
      if (calendarPopoverEl.contains(target)) return
      const trigger = document.getElementById('aac-time-trigger')
      if (trigger && trigger.contains(target)) return
      closeCalendarPopover()
    })
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.calendarOpen) closeCalendarPopover()
    })
  }
}

function formatDateFilterChipText() {
  const f = state.dateFilter
  if (!f.start && !f.end) return t('cal.preset.all')
  if (f.preset && f.preset !== 'custom' && f.preset !== 'all') {
    return t(`cal.preset.${f.preset}`)
  }
  if (f.granularity === 'year' && f.year) {
    return state.lang === 'zh' ? `${f.year}年` : String(f.year)
  }
  if (f.granularity === 'month' && f.year && f.monthIndex !== null) {
    return state.lang === 'zh'
      ? `${f.year}年${f.monthIndex + 1}月`
      : `${f.year}-${String(f.monthIndex + 1).padStart(2, '0')}`
  }
  if (f.start === f.end) return f.start
  return `${f.start} ~ ${f.end}`
}

function formatMonthHeading(year, monthIndex) {
  if (state.lang === 'zh') {
    return { yearText: `${year}年`, monthText: `${monthIndex + 1}月` }
  }
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return { yearText: String(year), monthText: names[monthIndex] }
}

function prevMonthPair(year, monthIndex) {
  if (monthIndex === 0) return { year: year - 1, monthIndex: 11 }
  return { year, monthIndex: monthIndex - 1 }
}

function nextMonthPair(year, monthIndex) {
  if (monthIndex === 11) return { year: year + 1, monthIndex: 0 }
  return { year, monthIndex: monthIndex + 1 }
}

function applyDateFilter(nextFilter, { syncCalendarMonth = true } = {}) {
  state.dateFilter = {
    preset: nextFilter.preset || 'all',
    start: nextFilter.start || null,
    end: nextFilter.end || null,
    granularity: nextFilter.granularity || (nextFilter.preset === 'all' ? 'all' : 'range'),
    year: nextFilter.year ?? null,
    monthIndex: nextFilter.monthIndex ?? null,
  }
  if (syncCalendarMonth && state.dateFilter.end) {
    const endDate = parseLocalDayKey(state.dateFilter.end)
    if (endDate) {
      state.calRightYear = endDate.getFullYear()
      state.calRightMonth = endDate.getMonth()
    }
  }
  pruneSelectionAndGroups()
  render()
  if (state.calendarOpen) renderCalendarPopover()
}

function applyCalendarPreset(presetKey) {
  state.calDraftStart = null
  state.calHoverDay = null
  state.calView = 'days'
  if (presetKey === 'custom') {
    if (state.dateFilter.preset === 'all') {
      const todayKey = toLocalDayKey(new Date())
      applyDateFilter({ preset: 'custom', start: todayKey, end: todayKey, granularity: 'day' })
    } else {
      applyDateFilter({ ...state.dateFilter, preset: 'custom' }, { syncCalendarMonth: false })
    }
    return
  }
  const range = computeDatePresetRange(presetKey, new Date())
  applyDateFilter({ ...range, granularity: presetKey === 'all' ? 'all' : 'preset' })
}

function handleDayClick(dayKey) {
  if (!state.calDraftStart) {
    state.calDraftStart = dayKey
    state.calHoverDay = null
    applyDateFilter(
      { preset: 'custom', start: dayKey, end: dayKey, granularity: 'day' },
      { syncCalendarMonth: false },
    )
    return
  }
  const lo = dayKey < state.calDraftStart ? dayKey : state.calDraftStart
  const hi = dayKey < state.calDraftStart ? state.calDraftStart : dayKey
  state.calDraftStart = null
  state.calHoverDay = null
  applyDateFilter(
    { preset: 'custom', start: lo, end: hi, granularity: lo === hi ? 'day' : 'range' },
    { syncCalendarMonth: false },
  )
}

function updateCalendarHoverPreview() {
  if (!calendarPopoverEl) return
  const activeStart = state.calDraftStart || state.dateFilter.start
  const activeEnd = state.calDraftStart
    ? (state.calHoverDay || state.calDraftStart)
    : state.dateFilter.end
  const lo = activeStart && activeEnd ? (activeStart <= activeEnd ? activeStart : activeEnd) : null
  const hi = activeStart && activeEnd ? (activeStart <= activeEnd ? activeEnd : activeStart) : null
  const isRange = Boolean(lo && hi && lo !== hi)

  const cells = calendarPopoverEl.querySelectorAll('.aac-calCell[data-day]')
  for (const cell of cells) {
    const day = cell.dataset.day
    cell.classList.remove('is-start', 'is-end', 'is-single', 'is-inRange')
    if (!lo || !hi) continue
    if (!isRange && day === lo) {
      cell.classList.add('is-single')
    } else if (isRange) {
      if (day === lo) cell.classList.add('is-start')
      else if (day === hi) cell.classList.add('is-end')
      else if (day > lo && day < hi) cell.classList.add('is-inRange')
    }
  }
}

function renderMonthGrid(year, monthIndex, todayKey, extraClass, showLeftArrow, showRightArrow, canGoNext) {
  const weekdays = state.lang === 'zh'
    ? ['日', '一', '二', '三', '四', '五', '六']
    : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
  const { yearText, monthText } = formatMonthHeading(year, monthIndex)

  const firstWeekday = new Date(year, monthIndex, 1).getDay()
  const totalDays = daysInMonth(year, monthIndex)
  const mm = String(monthIndex + 1).padStart(2, '0')

  const dayCells = []
  for (let i = 0; i < firstWeekday; i += 1) {
    dayCells.push(el('span', { className: 'aac-calEmpty', 'aria-hidden': 'true' }))
  }

  for (let day = 1; day <= totalDays; day += 1) {
    const dd = String(day).padStart(2, '0')
    const dayKey = `${year}-${mm}-${dd}`
    const isFuture = dayKey > todayKey
    const isToday = dayKey === todayKey
    const btn = el(
      'button',
      {
        type: 'button',
        className: `aac-calDay${isToday ? ' is-today' : ''}${isFuture ? ' is-future' : ''}`,
        disabled: isFuture,
        'aria-label': dayKey,
        onClick: () => handleDayClick(dayKey),
        onMouseenter: () => {
          if (!state.calDraftStart || isFuture) return
          state.calHoverDay = dayKey
          updateCalendarHoverPreview()
        },
      },
      el('span', { className: 'aac-calDayNum', text: String(day) }),
      isToday ? el('span', { className: 'aac-calTodayDot', 'aria-hidden': 'true' }) : '',
    )
    dayCells.push(el('div', { className: 'aac-calCell', 'data-day': dayKey }, btn))
  }

  const leftNav = showLeftArrow
    ? el(
      'button',
      {
        type: 'button',
        className: 'aac-calNavBtn',
        'aria-label': t('cal.prevMonth'),
        onClick: () => {
          const prev = prevMonthPair(state.calRightYear, state.calRightMonth)
          state.calRightYear = prev.year
          state.calRightMonth = prev.monthIndex
          renderCalendarPopover()
        },
      },
      ICONS.chevronLeft(14),
    )
    : el(
      'span',
      { className: 'aac-calNavLeftSlot' },
      el('span', { className: 'aac-calNavSpacer', 'aria-hidden': 'true' }),
      el(
        'button',
        {
          type: 'button',
          className: 'aac-calNavBtn aac-calNavBtn--narrowPrev',
          'aria-label': t('cal.prevMonth'),
          onClick: () => {
            const prev = prevMonthPair(state.calRightYear, state.calRightMonth)
            state.calRightYear = prev.year
            state.calRightMonth = prev.monthIndex
            renderCalendarPopover()
          },
        },
        ICONS.chevronLeft(14),
      ),
    )

  const rightNav = showRightArrow
    ? el(
      'button',
      {
        type: 'button',
        className: 'aac-calNavBtn',
        disabled: !canGoNext,
        'aria-label': t('cal.nextMonth'),
        onClick: () => {
          if (!canGoNext) return
          const next = nextMonthPair(state.calRightYear, state.calRightMonth)
          state.calRightYear = next.year
          state.calRightMonth = next.monthIndex
          renderCalendarPopover()
        },
      },
      ICONS.chevronRight(14),
    )
    : el('span', { className: 'aac-calNavSpacer', 'aria-hidden': 'true' })

  const titleButtons = state.lang === 'zh'
    ? [
      el('button', {
        type: 'button',
        className: 'aac-calTitleBtn',
        title: t('cal.pickYearHint'),
        onClick: () => {
          state.calPickerYear = year
          state.calDecadeStart = year - 11
          state.calView = 'years'
          renderCalendarPopover()
        },
        text: yearText,
      }),
      el('button', {
        type: 'button',
        className: 'aac-calTitleBtn',
        title: t('cal.pickMonthHint'),
        onClick: () => {
          state.calPickerYear = year
          state.calView = 'months'
          renderCalendarPopover()
        },
        text: monthText,
      }),
    ]
    : [
      el('button', {
        type: 'button',
        className: 'aac-calTitleBtn',
        title: t('cal.pickMonthHint'),
        onClick: () => {
          state.calPickerYear = year
          state.calView = 'months'
          renderCalendarPopover()
        },
        text: monthText,
      }),
      el('button', {
        type: 'button',
        className: 'aac-calTitleBtn',
        title: t('cal.pickYearHint'),
        onClick: () => {
          state.calPickerYear = year
          state.calDecadeStart = year - 11
          state.calView = 'years'
          renderCalendarPopover()
        },
        text: yearText,
      }),
    ]

  return el(
    'div',
    { className: `aac-calMonth ${extraClass}` },
    el(
      'div',
      { className: 'aac-calMonthHead' },
      leftNav,
      el('div', { className: 'aac-calMonthTitle' }, ...titleButtons),
      rightNav,
    ),
    el(
      'div',
      { className: 'aac-calWeekdays', 'aria-hidden': 'true' },
      weekdays.map(w => el('span', { className: 'aac-calWeekday', text: w })),
    ),
    el('div', { className: 'aac-calDays' }, ...dayCells),
  )
}

function renderMonthsPicker(today) {
  const year = state.calPickerYear
  const currentYear = today.getFullYear()
  const currentMonth = today.getMonth()
  const canGoNext = year < currentYear
  const labels = state.lang === 'zh'
    ? ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
    : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

  const cells = labels.map((label, idx) => {
    const isFuture = year > currentYear || (year === currentYear && idx > currentMonth)
    const isActive = state.dateFilter.granularity === 'month'
      && state.dateFilter.year === year
      && state.dateFilter.monthIndex === idx
    return el('button', {
      type: 'button',
      className: `aac-calPickTile${isActive ? ' is-active' : ''}`,
      disabled: isFuture,
      onClick: () => {
        const range = computeMonthRange(year, idx, today)
        if (!range) return
        state.calDraftStart = null
        state.calHoverDay = null
        state.calView = 'days'
        applyDateFilter(range)
      },
      text: label,
    })
  })

  return el(
    'div',
    { className: 'aac-calSubView' },
    el(
      'div',
      { className: 'aac-calMonthHead' },
      el('button', {
        type: 'button',
        className: 'aac-calNavBtn',
        'aria-label': t('cal.prevYear'),
        onClick: () => {
          state.calPickerYear -= 1
          renderCalendarPopover()
        },
      }, ICONS.chevronLeft(14)),
      el('button', {
        type: 'button',
        className: 'aac-calTitleBtn',
        title: t('cal.pickYearHint'),
        onClick: () => {
          state.calDecadeStart = year - 11
          state.calView = 'years'
          renderCalendarPopover()
        },
        text: state.lang === 'zh' ? `${year}年` : String(year),
      }),
      el('button', {
        type: 'button',
        className: 'aac-calNavBtn',
        disabled: !canGoNext,
        'aria-label': t('cal.nextYear'),
        onClick: () => {
          if (!canGoNext) return
          state.calPickerYear += 1
          renderCalendarPopover()
        },
      }, ICONS.chevronRight(14)),
    ),
    el('div', { className: 'aac-calPickGrid' }, ...cells),
    el(
      'div',
      { className: 'aac-calSubActions' },
      el('button', {
        type: 'button',
        className: 'aac-btn aac-btnGhost',
        disabled: year > currentYear,
        onClick: () => {
          const range = computeYearRange(year, today)
          if (!range) return
          state.calDraftStart = null
          state.calHoverDay = null
          state.calView = 'days'
          applyDateFilter(range)
        },
        text: t('cal.selectWholeYear', { year }),
      }),
      el('button', {
        type: 'button',
        className: 'aac-btn aac-btnGhost',
        onClick: () => {
          state.calView = 'days'
          renderCalendarPopover()
        },
        text: t('cal.backToDays'),
      }),
    ),
  )
}

function renderYearsPicker(today) {
  const currentYear = today.getFullYear()
  const startYear = state.calDecadeStart
  const endYear = startYear + 11
  const canGoNext = endYear < currentYear

  const cells = []
  for (let y = startYear; y <= endYear; y += 1) {
    const isFuture = y > currentYear
    const isActive = state.dateFilter.granularity === 'year' && state.dateFilter.year === y
    cells.push(el('button', {
      type: 'button',
      className: `aac-calPickTile${isActive ? ' is-active' : ''}`,
      disabled: isFuture,
      onClick: () => {
        const range = computeYearRange(y, today)
        if (!range) return
        state.calDraftStart = null
        state.calHoverDay = null
        state.calView = 'days'
        applyDateFilter(range)
      },
      text: state.lang === 'zh' ? `${y}年` : String(y),
    }))
  }

  return el(
    'div',
    { className: 'aac-calSubView' },
    el(
      'div',
      { className: 'aac-calMonthHead' },
      el('button', {
        type: 'button',
        className: 'aac-calNavBtn',
        'aria-label': t('cal.prevDecade'),
        onClick: () => {
          state.calDecadeStart -= 12
          renderCalendarPopover()
        },
      }, ICONS.chevronLeft(14)),
      el('span', { className: 'aac-calRangeTitle', text: `${startYear} - ${endYear}` }),
      el('button', {
        type: 'button',
        className: 'aac-calNavBtn',
        disabled: !canGoNext,
        'aria-label': t('cal.nextDecade'),
        onClick: () => {
          if (!canGoNext) return
          state.calDecadeStart = Math.min(currentYear - 11, state.calDecadeStart + 12)
          renderCalendarPopover()
        },
      }, ICONS.chevronRight(14)),
    ),
    el('div', { className: 'aac-calPickGrid' }, ...cells),
    el(
      'div',
      { className: 'aac-calSubActions' },
      el('span', {}),
      el('button', {
        type: 'button',
        className: 'aac-btn aac-btnGhost',
        onClick: () => {
          state.calView = 'days'
          renderCalendarPopover()
        },
        text: t('cal.backToDays'),
      }),
    ),
  )
}

function renderCalendarPopover() {
  if (!calendarPopoverEl) return
  calendarPopoverEl.setAttribute('aria-label', t('cal.ariaLabel'))
  const today = new Date()
  const todayKey = toLocalDayKey(today)
  const presets = ['all', 'today', 'yesterday', 'last7', 'last30', 'thisMonth', 'lastMonth', 'thisYear', 'custom']

  const presetNodes = presets.map((key) => {
    const active = state.dateFilter.preset === key
    return el(
      'button',
      {
        type: 'button',
        className: `aac-calPreset${key === 'custom' ? ' is-custom' : ''}`,
        'data-active': active ? 'true' : 'false',
        onClick: () => applyCalendarPreset(key),
      },
      el('span', { text: t(`cal.preset.${key}`) }),
      active && key !== 'custom' ? el('span', { className: 'aac-calPresetCheck', 'aria-hidden': 'true' }, ICONS.check(13)) : '',
    )
  })

  let rightBody
  if (state.calView === 'months') {
    rightBody = renderMonthsPicker(today)
  } else if (state.calView === 'years') {
    rightBody = renderYearsPicker(today)
  } else {
    const leftPair = prevMonthPair(state.calRightYear, state.calRightMonth)
    const canGoNext = state.calRightYear < today.getFullYear()
      || (state.calRightYear === today.getFullYear() && state.calRightMonth < today.getMonth())
    rightBody = el(
      'div',
      {
        className: 'aac-calMonthsRow',
        onMouseleave: () => {
          if (!state.calDraftStart) return
          state.calHoverDay = null
          updateCalendarHoverPreview()
        },
      },
      renderMonthGrid(leftPair.year, leftPair.monthIndex, todayKey, 'aac-calMonth--left', true, false, false),
      renderMonthGrid(state.calRightYear, state.calRightMonth, todayKey, 'aac-calMonth--right', false, true, canGoNext),
    )
  }

  const summaryText = state.calDraftStart
    ? t('cal.pickEndHint', { start: state.calDraftStart })
    : (hasActiveDateFilter()
      ? (state.dateFilter.start === state.dateFilter.end
        ? state.dateFilter.start
        : `${state.dateFilter.start} ~ ${state.dateFilter.end}`)
      : t('cal.summaryAll'))

  calendarPopoverEl.replaceChildren(
    el(
      'div',
      { className: 'aac-calLayout' },
      el('div', { className: 'aac-calPresets' }, ...presetNodes),
      el(
        'div',
        { className: 'aac-calMain' },
        rightBody,
        el(
          'div',
          { className: 'aac-calFooter' },
          el('span', { className: 'aac-calSummary', text: summaryText }),
          el(
            'div',
            { className: 'aac-calFooterActions' },
            hasActiveDateFilter()
              ? el('button', {
                type: 'button',
                className: 'aac-btn aac-btnGhost',
                onClick: () => applyCalendarPreset('all'),
                text: t('cal.reset'),
              })
              : '',
            el('button', {
              type: 'button',
              className: 'aac-btn aac-btnGhost',
              onClick: () => closeCalendarPopover(),
              text: t('cal.done'),
            }),
          ),
        ),
      ),
    ),
  )

  if (state.calView === 'days') {
    updateCalendarHoverPreview()
  }
}

// ================= Native <dialog> management =================

const confirmDialogEl = document.getElementById('confirm-dialog')

function installLightDismissFallback(dialogEl, canClose) {
  if ('closedBy' in HTMLDialogElement.prototype) return
  const outside = (e) => {
    const r = dialogEl.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }
  let pressedOutside = false
  dialogEl.addEventListener('pointerdown', (e) => { pressedOutside = outside(e) })
  dialogEl.addEventListener('pointerup', (e) => {
    if (pressedOutside && outside(e) && canClose()) dialogEl.close('')
  })
}

installLightDismissFallback(confirmDialogEl, () => state.busy === null)

confirmDialogEl.addEventListener('cancel', (e) => { if (state.busy !== null) e.preventDefault() })
confirmDialogEl.addEventListener('close', () => {
  confirmDialogEl.returnValue = ''
  state.confirm = null
  render()
})

function openConfirmDialog(kind, items) {
  if (state.busy !== null || items.length === 0) return
  closeCalendarPopover()
  state.confirm = { kind, items, ack: false, error: null }
  renderDialog()
  if (!confirmDialogEl.open) confirmDialogEl.showModal()
}

function closeConfirmDialog() {
  if (confirmDialogEl.open) confirmDialogEl.close('')
  state.confirm = null
}

function renderDialog() {
  const modal = state.confirm
  confirmDialogEl.replaceChildren()
  if (!modal) return

  const purge = modal.kind === 'purge-batch'
  const count = modal.items.length
  const batch = count > 1
  const titleText = t(
    batch
      ? (purge ? 'confirm.batchPurge.title' : 'confirm.batchTrash.title')
      : (purge ? 'confirm.purge.title' : 'confirm.trash.title'),
    { count },
  )
  const descText = t(
    batch
      ? (purge ? 'confirm.batchPurge.desc' : 'confirm.batchTrash.desc')
      : (purge ? 'confirm.purge.desc' : 'confirm.trash.desc'),
    { count },
  )
  const confirmLabel = state.busy !== null ? t('working') : (purge ? t('action.purge') : t('action.toTrash'))
  const locale = state.lang === 'zh' ? 'zh-CN' : 'en-US'

  const metaFor = (item) => {
    const when = formatDate(item.updateTime ?? item.createTime, locale)
    return [
      formatProjectLabel(item),
      when ? t('meta.updated', { time: when }) : null,
    ].filter(Boolean).join(' · ')
  }

  let targetContent
  if (batch) {
    targetContent = [
      el('span', { className: 'aac-targetLabel', text: t('confirm.targetMany', { count }) }),
      el(
        'ul',
        { className: 'aac-targetList', role: 'list' },
        modal.items.map(item => el(
          'li',
          { className: 'aac-targetItem' },
          el('span', { className: 'aac-targetItemTitle', text: item.displayTitle || t('untitled') }),
          el('span', { className: 'aac-targetItemMeta', text: metaFor(item) }),
        )),
      ),
    ]
  } else {
    const item = modal.items[0]
    targetContent = [
      el('span', { className: 'aac-targetLabel', text: t('confirm.target') }),
      el('span', { className: 'aac-targetTitle', text: item.displayTitle || t('untitled') }),
      el('span', { className: 'aac-targetMeta', text: metaFor(item) }),
      el('code', { className: 'aac-targetId', text: item.conversationId }),
    ]
  }

  confirmDialogEl.setAttribute('aria-labelledby', 'aac-confirm-title')
  confirmDialogEl.setAttribute('aria-describedby', 'aac-confirm-desc aac-confirm-target')
  if (state.busy !== null) confirmDialogEl.setAttribute('aria-busy', 'true')
  else confirmDialogEl.removeAttribute('aria-busy')

  const cancelBtn = el('button', {
    type: 'button',
    className: 'aac-btn',
    autofocus: true,
    disabled: state.busy !== null,
    onClick: () => closeConfirmDialog(),
    text: t('cancel'),
  })

  const confirmBtn = el('button', {
    type: 'button',
    className: purge ? 'aac-btn aac-btnDangerSolid' : 'aac-btn aac-btnDanger',
    disabled: state.busy !== null || (purge && !modal.ack),
    onClick: () => { void submitConfirm() },
    text: confirmLabel,
  })

  let ackRow = null
  if (purge) {
    const ackId = 'aac-purge-ack'
    const ackInput = el('input', {
      id: ackId,
      type: 'checkbox',
      checked: modal.ack,
      disabled: state.busy !== null,
      onChange: (e) => {
        modal.ack = e.target.checked
        confirmBtn.disabled = state.busy !== null || !modal.ack
      },
    })
    ackRow = el(
      'label',
      { className: 'aac-ack', for: ackId },
      ackInput,
      el('span', { text: batch ? t('confirm.batchPurge.ack', { count }) : t('confirm.purge.ack') }),
    )
  }

  confirmDialogEl.append(
    el(
      'div',
      { className: 'aac-modalHead' },
      el('span', { className: 'aac-modalIcon', 'aria-hidden': 'true' }, purge ? ICONS.trash(18) : ICONS.archive(18)),
      el('h1', { id: 'aac-confirm-title', text: titleText }),
    ),
    el('p', { id: 'aac-confirm-desc', className: 'aac-modalDesc', text: descText }),
    el('div', { id: 'aac-confirm-target', className: 'aac-target' }, targetContent),
    ackRow || '',
    modal.error ? el('p', { className: 'aac-confirmError', role: 'alert', text: modal.error }) : '',
    el('div', { className: 'aac-modalActions' }, cancelBtn, confirmBtn),
  )
}

// ================= Main Page Rendering =================

const rootEl = document.getElementById('app-root')

function renderRow(item) {
  const isUnarchived = state.tab === 'unarchived'
  const id = itemKeyFor(state.tab, item)
  const title = item.displayTitle || t('untitled')
  const selected = state.selected.has(id)
  const disabled = state.busy !== null
  const locale = state.lang === 'zh' ? 'zh-CN' : 'en-US'

  const badges = []
  if (item.runState === 'RUN_STATE_RUNNING') {
    badges.push(el('span', { className: 'aac-badge', 'data-tone': 'warn', text: t('badge.running') }))
  } else if (item.runState === 'RUN_STATE_CANCELLING') {
    badges.push(el('span', { className: 'aac-badge', 'data-tone': 'warn', text: t('badge.cancelling') }))
  }
  if (item.isCurrent) {
    badges.push(el('span', { className: 'aac-badge', 'data-tone': 'warn', text: t('badge.current') }))
  }
  if (item.pinned) badges.push(el('span', { className: 'aac-badge', text: t('badge.pinned') }))
  if (item.starred) badges.push(el('span', { className: 'aac-badge', text: t('badge.starred') }))

  const checkId = `aac-sel-${id.replace(/[^A-Za-z0-9_-]/g, '_')}`
  const checkbox = el('input', {
    id: checkId,
    type: 'checkbox',
    className: 'aac-check',
    checked: selected,
    disabled,
    'aria-label': t('select.item', { title }),
    onChange: (e) => {
      if (e.target.checked) state.selected.add(id)
      else state.selected.delete(id)
      render()
    },
  })

  // 按项目分组时隐藏会话下的项目分组提示与时间提示；按时间分组时展示项目名与 HH:mm 时间
  let metaRow = ''
  if (state.groupMode === 'time') {
    const timeText = formatTimeOfDay(item.updateTime ?? item.createTime, locale)
    const metaParts = [
      formatProjectLabel(item),
      timeText || null,
      ...(Array.isArray(item.tags) && item.tags.length > 0 ? [item.tags.join(', ')] : []),
    ].filter(Boolean)
    if (metaParts.length > 0) {
      const metaSpans = []
      metaParts.forEach((part, index) => {
        if (index > 0) metaSpans.push(el('span', { 'aria-hidden': 'true', text: '·' }))
        metaSpans.push(el('span', { text: part }))
      })
      metaRow = el('div', { className: 'aac-rowMeta' }, ...metaSpans)
    }
  }

  return el(
    'li',
    { className: 'aac-row', 'data-conversation-id': item.conversationId },
    el('label', { className: 'aac-checkWrap', for: checkId, title: t('select.item', { title }) }, checkbox),
    el(
      'div',
      { className: 'aac-rowMain' },
      el(
        'div',
        { className: 'aac-rowTitleLine' },
        typeof window.sidecar?.ui?.toggleConversation === 'function'
          ? el('button', {
            type: 'button',
            className: 'aac-rowTitleBtn',
            title: item.conversationId,
            'aria-label': t('action.openChat', { title }),
            onClick: () => window.sidecar.ui.toggleConversation(item.conversationId),
            text: title,
          })
          : el('span', { className: 'aac-rowTitle', title: item.conversationId, text: title }),
        ...badges,
      ),
      metaRow,
      !isUnarchived && item.isCurrent ? el('p', { className: 'aac-rowNote', text: t('hint.current') }) : '',
      !isUnarchived && !item.isCurrent && item.running ? el('p', { className: 'aac-rowNote', text: t('hint.running') }) : '',
    ),
  )
}

function renderGroup(group, index) {
  const expanded = state.expandedGroups.has(group.key)
  const groupIds = group.items.map(item => itemKeyFor(state.tab, item))
  const groupSelectedCount = groupIds.reduce((count, id) => count + (state.selected.has(id) ? 1 : 0), 0)
  const groupAllSelected = group.items.length > 0 && groupSelectedCount === group.items.length
  const groupSomeSelected = groupSelectedCount > 0 && !groupAllSelected
  const groupBlockedCount = state.tab === 'unarchived'
    ? 0
    : group.items.filter(item => state.selected.has(itemKeyFor(state.tab, item)) && blocksDestructive(item)).length

  let groupAriaLabel = `${t(expanded ? 'group.collapse' : 'group.expand', { label: group.label })} ${t('group.count', { count: group.items.length })}`
  if (groupSelectedCount > 0) groupAriaLabel += ` ${t('group.selected', { count: groupSelectedCount })}`
  if (groupBlockedCount > 0) groupAriaLabel += ` ${t('group.blocked', { count: groupBlockedCount })}`

  const panelId = `aac-group-${index}`
  const checkId = `aac-grp-sel-${index}`
  const groupCheckbox = el('input', {
    id: checkId,
    type: 'checkbox',
    className: 'aac-check',
    checked: groupAllSelected,
    indeterminate: groupSomeSelected,
    disabled: state.busy !== null,
    'aria-label': t('select.group', { label: group.label }),
    onChange: (e) => {
      for (const id of groupIds) {
        if (e.target.checked) state.selected.add(id)
        else state.selected.delete(id)
      }
      render()
    },
  })

  return el(
    'section',
    { className: 'aac-group', 'data-group-key': group.key },
    el(
      'div',
      { className: 'aac-groupHead' },
      el('label', { className: 'aac-checkWrap', for: checkId, title: t('select.group', { label: group.label }) }, groupCheckbox),
      el(
        'button',
        {
          type: 'button',
          className: 'aac-groupToggle',
          'aria-expanded': expanded ? 'true' : 'false',
          'aria-controls': expanded ? panelId : undefined,
          'aria-label': groupAriaLabel,
          onClick: () => {
            if (state.expandedGroups.has(group.key)) state.expandedGroups.delete(group.key)
            else state.expandedGroups.add(group.key)
            render()
          },
        },
        ICONS.chevron(),
        el('span', { className: 'aac-groupLabel', title: group.projectPath || group.projectId || group.label, text: group.label }),
        el('span', { className: 'aac-groupCount', text: t('group.count', { count: group.items.length }) }),
        groupSelectedCount > 0
          ? el('span', {
            className: 'aac-groupSelected',
            'data-warn': groupBlockedCount > 0 ? 'true' : undefined,
            text: groupBlockedCount > 0
              ? t('group.selectedBlocked', { selected: groupSelectedCount, blocked: groupBlockedCount })
              : t('group.selected', { count: groupSelectedCount }),
          })
          : '',
      ),
    ),
    expanded
      ? el(
        'div',
        { className: 'aac-groupBody', id: panelId },
        el('ul', { className: 'aac-list', role: 'list', 'aria-label': group.label }, group.items.map(renderRow)),
      )
      : '',
  )
}

function render() {
  document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'
  document.title = `${t('title')} | Antigravity`

  const activeSearchEl = document.activeElement?.id === 'aac-search-input' ? document.activeElement : null
  const selStart = activeSearchEl ? activeSearchEl.selectionStart : null
  const selEnd = activeSearchEl ? activeSearchEl.selectionEnd : null

  const refreshing = state.status === 'refreshing'
  const loadingInitial = state.status === 'loading' && state.data === null
  const stopped = state.status === 'stopped'
  const rawItems = currentRawItems()
  const visibleItems = currentVisibleItems()
  const groups = computeGroups(visibleItems, state.groupMode, state.tab)
  const locale = state.lang === 'zh' ? 'zh-CN' : 'en-US'

  const unarchivedCount = state.data ? (state.data.unarchived || []).length : 0
  const archivedCount = state.data ? (state.data.archived || []).length : 0
  const trashCount = state.data ? (state.data.trash || []).length : 0
  const selectedItems = visibleItems.filter(item => state.selected.has(itemKeyFor(state.tab, item)))
  const selectedCount = selectedItems.length
  const allSelected = visibleItems.length > 0 && selectedCount === visibleItems.length
  const someSelected = selectedCount > 0 && !allSelected
  const blockedSelected = state.tab === 'unarchived' ? 0 : selectedItems.filter(blocksDestructive).length

  const header = el(
    'header',
    { className: 'aac-heading' },
    el(
      'div',
      {},
      el('h1', { tabindex: '-1', text: t('title') }),
      el('p', { className: 'aac-subtitle', text: t('subtitle') }),
    ),
    el(
      'div',
      { className: 'aac-headingActions' },
      el('button', {
        type: 'button',
        className: 'aac-btn',
        'aria-label': t('langLabel'),
        onClick: () => {
          state.lang = state.lang === 'zh' ? 'en' : 'zh'
          render()
          if (state.calendarOpen) renderCalendarPopover()
        },
        text: t('langToggle'),
      }),
      el(
        'button',
        {
          type: 'button',
          className: 'aac-btn',
          disabled: state.busy !== null || state.status === 'loading' || refreshing,
          onClick: () => { void refreshState() },
        },
        refreshing ? el('span', { className: 'aac-spinner aac-spinnerSmall', 'aria-hidden': 'true' }) : ICONS.refresh(15),
        refreshing ? t('refreshing') : t('refresh'),
      ),
    ),
  )

  const mainChildren = []
  if (state.toast) {
    mainChildren.push(
      el(
        'div',
        {
          className: 'aac-notice',
          'data-tone': state.toast.kind,
          role: state.toast.kind === 'error' ? 'alert' : 'status',
        },
        el('span', { className: 'aac-noticeDot', 'aria-hidden': 'true' }),
        el('span', { className: 'aac-noticeText', text: state.toast.text }),
        el(
          'button',
          {
            type: 'button',
            className: 'aac-dismiss',
            'aria-label': t('notice.dismiss'),
            onClick: () => {
              state.toast = null
              render()
            },
          },
          ICONS.close(13),
        ),
      ),
    )
  }

  if (stopped) {
    mainChildren.push(
      el(
        'div',
        { className: 'aac-stateCard', role: 'status' },
        el('span', { className: 'aac-stateGlyph', 'aria-hidden': 'true' }, ICONS.power(22)),
        el('p', { className: 'aac-stateTitle', text: t('stoppedTitle') }),
        el('p', { className: 'aac-stateHint', text: t('stoppedHint') }),
      ),
    )
  } else if (loadingInitial) {
    mainChildren.push(
      el(
        'div',
        { className: 'aac-stateCard', role: 'status' },
        el(
          'span',
          { className: 'aac-loadingRow' },
          el('span', { className: 'aac-spinner', 'aria-hidden': 'true' }),
          el('span', { text: t('loading') }),
        ),
      ),
    )
  } else if (state.status === 'error' && state.data === null) {
    mainChildren.push(
      el(
        'div',
        { className: 'aac-stateCard', role: 'alert' },
        el('span', { className: 'aac-stateGlyph', 'aria-hidden': 'true' }, ICONS.archive(22)),
        el('p', { className: 'aac-stateTitle', text: t('loadFailed') }),
        state.loadError ? el('p', { className: 'aac-stateDetail', text: state.loadError }) : '',
        el(
          'div',
          { className: 'aac-stateActions' },
          el('button', {
            type: 'button',
            className: 'aac-btn aac-btnPrimary',
            onClick: () => { void refreshState() },
            text: t('retry'),
          }),
        ),
      ),
    )
  } else if (state.data !== null) {
    const searchInput = el('input', {
      id: 'aac-search-input',
      type: 'search',
      className: 'aac-searchInput',
      value: state.query,
      placeholder: t('search.placeholder'),
      'aria-label': t('search.label'),
      onInput: (e) => {
        state.query = e.target.value
        pruneSelectionAndGroups()
        render()
      },
    })

    const switchTab = (nextTab) => {
      if (state.tab === nextTab) return
      state.tab = nextTab
      state.selected = new Set()
      pruneSelectionAndGroups()
      render()
    }

    const timeFilterActive = state.groupMode === 'time' && hasActiveDateFilter()

    mainChildren.push(
      el(
        'div',
        { className: 'aac-controls' },
        el(
          'div',
          { className: 'aac-tabs', role: 'group', 'aria-label': t('tabs.label') },
          el('button', {
            type: 'button',
            className: 'aac-filterTab',
            'aria-pressed': state.tab === 'unarchived' ? 'true' : 'false',
            disabled: state.busy !== null,
            onClick: () => switchTab('unarchived'),
            text: t('tab.unarchived', { count: unarchivedCount }),
          }),
          el('button', {
            type: 'button',
            className: 'aac-filterTab',
            'aria-pressed': state.tab === 'archived' ? 'true' : 'false',
            disabled: state.busy !== null,
            onClick: () => switchTab('archived'),
            text: t('tab.archived', { count: archivedCount }),
          }),
          el('button', {
            type: 'button',
            className: 'aac-filterTab',
            'aria-pressed': state.tab === 'trash' ? 'true' : 'false',
            disabled: state.busy !== null,
            onClick: () => switchTab('trash'),
            text: t('tab.trash', { count: trashCount }),
          }),
        ),
        el(
          'div',
          { className: 'aac-controlsRight' },
          el(
            'div',
            { className: 'aac-searchWrap' },
            el('label', { className: 'visually-hidden', for: 'aac-search-input', text: t('search.label') }),
            searchInput,
            state.query !== ''
              ? el(
                'button',
                {
                  type: 'button',
                  className: 'aac-searchClear',
                  'aria-label': t('search.clear'),
                  onClick: () => {
                    state.query = ''
                    pruneSelectionAndGroups()
                    render()
                  },
                },
                ICONS.close(12),
              )
              : '',
          ),
          el(
            'div',
            { className: 'aac-groupSwitch', role: 'group', 'aria-label': t('group.mode.label') },
            el('span', { text: t('group.mode.label') }),
            el(
              'div',
              { className: 'aac-segmented' },
              el('button', {
                type: 'button',
                className: 'aac-segment',
                'aria-pressed': state.groupMode === 'project' ? 'true' : 'false',
                disabled: state.busy !== null,
                onClick: () => {
                  closeCalendarPopover()
                  if (state.groupMode === 'project') return
                  state.groupMode = 'project'
                  pruneSelectionAndGroups()
                  render()
                },
                text: t('group.project'),
              }),
              el(
                'button',
                {
                  id: 'aac-time-trigger',
                  type: 'button',
                  className: 'aac-segment aac-timeTrigger',
                  'aria-pressed': state.groupMode === 'time' ? 'true' : 'false',
                  'aria-expanded': state.calendarOpen ? 'true' : 'false',
                  'aria-controls': 'calendar-popover',
                  disabled: state.busy !== null,
                  onPointerdown: () => {
                    calWasOpenAtPointerDown = isCalendarOpen()
                  },
                  onClick: () => {
                    const wasOpen = calWasOpenAtPointerDown
                    calWasOpenAtPointerDown = false
                    if (state.groupMode !== 'time') {
                      state.groupMode = 'time'
                      pruneSelectionAndGroups()
                      render()
                      openCalendarPopover()
                      return
                    }
                    if (wasOpen) {
                      closeCalendarPopover()
                    } else {
                      openCalendarPopover()
                    }
                  },
                },
                ICONS.calendar(13),
                el('span', { text: t('group.time') }),
                timeFilterActive ? el('span', { className: 'aac-timeDot', 'aria-hidden': 'true' }) : '',
              ),
            ),
          ),
        ),
      ),
    )

    if (timeFilterActive) {
      mainChildren.push(
        el(
          'div',
          { className: 'aac-dateFilterBar' },
          el(
            'button',
            {
              type: 'button',
              className: 'aac-dateChip',
              title: t('cal.chipEdit'),
              onClick: () => openCalendarPopover(),
            },
            ICONS.calendar(13),
            el('span', { text: formatDateFilterChipText() }),
            state.dateFilter.preset !== 'custom' && state.dateFilter.start
              ? el('span', {
                className: 'aac-dateChipRange',
                text: state.dateFilter.start === state.dateFilter.end
                  ? state.dateFilter.start
                  : `${state.dateFilter.start} ~ ${state.dateFilter.end}`,
              })
              : '',
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'aac-dateChipClear',
              'aria-label': t('cal.clearFilter'),
              onClick: () => applyCalendarPreset('all'),
            },
            ICONS.close(12),
            el('span', { text: t('cal.reset') }),
          ),
        ),
      )
    }

    if (visibleItems.length > 0) {
      const masterCheckbox = el('input', {
        id: 'aac-select-all',
        type: 'checkbox',
        className: 'aac-check',
        checked: allSelected,
        indeterminate: someSelected,
        disabled: state.busy !== null,
        'aria-label': selectedCount > 0
          ? t('select.summary', { selected: selectedCount, total: visibleItems.length })
          : t('select.all'),
        onChange: (e) => {
          state.selected = e.target.checked
            ? new Set(visibleItems.map(item => itemKeyFor(state.tab, item)))
            : new Set()
          render()
        },
      })

      const batchArchiveBusy = state.busy === 'batch:archive'
      const batchUnarchiveBusy = state.busy === 'batch:unarchive'
      const batchRecoverBusy = state.busy === 'batch:recover'

      let bulkButtons
      if (state.tab === 'unarchived') {
        bulkButtons = [
          el(
            'button',
            {
              type: 'button',
              className: selectedCount > 0 ? 'aac-btn aac-btnPrimary' : 'aac-btn',
              disabled: state.busy !== null || selectedCount === 0,
              'aria-busy': batchArchiveBusy ? 'true' : undefined,
              onClick: () => { void handleBatchArchive(selectedItems.map(item => item.conversationId)) },
            },
            batchArchiveBusy ? el('span', { className: 'aac-spinner aac-spinnerSmall', 'aria-hidden': 'true' }) : ICONS.archive(14),
            batchArchiveBusy ? t('working') : t('action.batchArchive'),
          ),
        ]
      } else if (state.tab === 'archived') {
        bulkButtons = [
          el(
            'button',
            {
              type: 'button',
              className: 'aac-btn',
              disabled: state.busy !== null || selectedCount === 0,
              'aria-busy': batchUnarchiveBusy ? 'true' : undefined,
              onClick: () => { void handleBatchUnarchive(selectedItems.map(item => item.conversationId)) },
            },
            batchUnarchiveBusy ? el('span', { className: 'aac-spinner aac-spinnerSmall', 'aria-hidden': 'true' }) : ICONS.restore(14),
            batchUnarchiveBusy ? t('working') : t('action.batchUnarchive'),
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'aac-btn aac-btnDanger',
              disabled: state.busy !== null || selectedCount === 0 || blockedSelected > 0,
              title: blockedSelected > 0 ? t('hint.batchBlocked', { count: blockedSelected }) : undefined,
              onClick: () => openConfirmDialog('trash-batch', selectedItems),
            },
            ICONS.trash(14),
            t('action.batchTrash'),
          ),
        ]
      } else {
        bulkButtons = [
          el(
            'button',
            {
              type: 'button',
              className: 'aac-btn',
              disabled: state.busy !== null || selectedCount === 0,
              'aria-busy': batchRecoverBusy ? 'true' : undefined,
              onClick: () => { void handleBatchRecover(selectedItems.map(item => item.entryId)) },
            },
            batchRecoverBusy ? el('span', { className: 'aac-spinner aac-spinnerSmall', 'aria-hidden': 'true' }) : ICONS.restore(14),
            batchRecoverBusy ? t('working') : t('action.batchRecover'),
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'aac-btn aac-btnDanger',
              disabled: state.busy !== null || selectedCount === 0 || blockedSelected > 0,
              title: blockedSelected > 0 ? t('hint.batchBlocked', { count: blockedSelected }) : undefined,
              onClick: () => openConfirmDialog('purge-batch', selectedItems),
            },
            ICONS.trash(14),
            t('action.batchPurge'),
          ),
        ]
      }

      mainChildren.push(
        el(
          'div',
          { className: 'aac-bulkBar', 'data-active': selectedCount > 0 ? 'true' : 'false' },
          el(
            'div',
            { className: 'aac-bulkLeft' },
            el(
              'label',
              { className: 'aac-masterCheck', for: 'aac-select-all' },
              masterCheckbox,
              el('span', {
                role: 'status',
                'aria-live': 'polite',
                'aria-atomic': 'true',
                text: selectedCount > 0
                  ? t('select.summary', { selected: selectedCount, total: visibleItems.length })
                  : t('select.all'),
              }),
            ),
            selectedCount > 0
              ? el('button', {
                type: 'button',
                className: 'aac-clearSel',
                disabled: state.busy !== null,
                onClick: () => {
                  state.selected = new Set()
                  render()
                },
                text: t('select.clear'),
              })
              : '',
          ),
          el('div', { className: 'aac-bulkActions', role: 'group', 'aria-label': t('batch.label') }, ...bulkButtons),
          blockedSelected > 0
            ? el('p', { className: 'aac-bulkHint', role: 'status', text: t('hint.batchBlocked', { count: blockedSelected }) })
            : '',
        ),
      )
    }

    let cardContent
    if (rawItems.length === 0) {
      const emptyIcon = state.tab === 'unarchived'
        ? ICONS.inbox(22)
        : (state.tab === 'archived' ? ICONS.archive(22) : ICONS.trash(21))
      const emptyKey = `empty.${state.tab}`
      cardContent = el(
        'div',
        { className: 'aac-stateCard', role: 'status' },
        el('span', { className: 'aac-stateGlyph', 'aria-hidden': 'true' }, emptyIcon),
        el('p', { className: 'aac-stateTitle', text: t(`${emptyKey}.title`) }),
        el('p', { className: 'aac-stateHint', text: t(`${emptyKey}.hint`) }),
      )
    } else if (visibleItems.length === 0) {
      cardContent = el(
        'div',
        { className: 'aac-stateCard', role: 'status' },
        el('span', { className: 'aac-stateGlyph', 'aria-hidden': 'true' }, ICONS.archive(22)),
        el('p', { className: 'aac-stateTitle', text: t('search.emptyTitle') }),
        el('p', { className: 'aac-stateHint', text: t('search.emptyHint') }),
      )
    } else {
      cardContent = groups.map(renderGroup)
    }

    mainChildren.push(
      el(
        'div',
        { className: 'aac-card', 'aria-busy': state.busy !== null || refreshing ? 'true' : undefined },
        cardContent,
      ),
    )
  }

  const footer = el(
    'footer',
    { className: 'aac-pageFooter' },
    el('p', { className: 'aac-pageFooterNote', text: t('footer.note') }),
    state.data?.generatedAt
      ? el('p', {
        className: 'aac-pageFooterTime',
        text: t('footer.updated', { time: formatDate(state.data.generatedAt, locale) }),
      })
      : '',
  )

  rootEl.replaceChildren(
    el('div', { className: 'aac-page' }, el('div', { className: 'aac-content' }, header, el('main', {}, ...mainChildren), footer)),
  )

  if (activeSearchEl) {
    const nextInput = document.getElementById('aac-search-input')
    if (nextInput) {
      nextInput.focus({ preventScroll: true })
      if (selStart !== null && selEnd !== null) nextInput.setSelectionRange(selStart, selEnd)
    }
  }
}

function reportRuntimeError(err) {
  const message = err?.message ? String(err.message) : String(err || 'Unknown error')
  if (state.data) {
    pushToast('error', message)
  } else {
    state.status = 'error'
    state.loadError = message
    render()
  }
}

window.addEventListener('error', (event) => {
  reportRuntimeError(event.error || event.message)
})
window.addEventListener('unhandledrejection', (event) => {
  reportRuntimeError(event.reason)
})

render()
void refreshState()
})()
