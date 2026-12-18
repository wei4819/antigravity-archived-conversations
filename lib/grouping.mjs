/**
 * 纯逻辑辅助函数：按天/按项目分组、关键词与日期范围筛选、日期与项目标签格式化。
 * 供 Sidecar 前端、CLI 与测试共用，零外部依赖。
 */

export function parseTimeMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const ms = Date.parse(value)
    return Number.isFinite(ms) ? ms : null
  }
  return null
}

/** 统一读取会话的最后会话时间（state.updateTime，缺省回退 createTime）。 */
export function itemTimestamp(_tab, item) {
  return parseTimeMs(item?.updateTime ?? item?.createTime)
}

export function blocksDestructive(item) {
  return item?.running === true || item?.isCurrent === true
}

export function formatProjectLabel(item) {
  if (item?.projectTitle && String(item.projectTitle).trim() !== '') {
    return String(item.projectTitle).trim()
  }
  if (item?.projectId && String(item.projectId).trim() !== '') {
    return `项目 · ${String(item.projectId).trim().slice(0, 8)}`
  }
  return '未分组'
}

export function formatDate(value, locale = 'zh-CN') {
  const ms = parseTimeMs(value)
  if (ms === null) return ''
  const date = new Date(ms)
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  } catch {
    return date.toISOString()
  }
}

export function formatTimeOfDay(value, locale = 'zh-CN') {
  const ms = parseTimeMs(value)
  if (ms === null) return ''
  const date = new Date(ms)
  try {
    return new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date)
  } catch {
    const hh = String(date.getHours()).padStart(2, '0')
    const mm = String(date.getMinutes()).padStart(2, '0')
    return `${hh}:${mm}`
  }
}

/** 将 Date 或时间戳转为本地日历键 YYYY-MM-DD。 */
export function toLocalDayKey(value) {
  const date = value instanceof Date
    ? value
    : (() => {
      const ms = parseTimeMs(value)
      return ms === null ? null : new Date(ms)
    })()
  if (!date || Number.isNaN(date.getTime())) return null
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function parseLocalDayKey(dayKey) {
  if (typeof dayKey !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }
  return date
}

export function shiftLocalDays(date, deltaDays) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + deltaDays)
}

export function daysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate()
}

/** 根据预设名计算本地起止日期键（均含首尾）；'all' 返回 null 起止。 */
export function computeDatePresetRange(preset, nowDate = new Date()) {
  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate())
  const todayKey = toLocalDayKey(today)
  if (preset === 'all') {
    return { preset: 'all', start: null, end: null }
  }
  if (preset === 'today') {
    return { preset: 'today', start: todayKey, end: todayKey }
  }
  if (preset === 'yesterday') {
    const yKey = toLocalDayKey(shiftLocalDays(today, -1))
    return { preset: 'yesterday', start: yKey, end: yKey }
  }
  if (preset === 'last7') {
    return { preset: 'last7', start: toLocalDayKey(shiftLocalDays(today, -6)), end: todayKey }
  }
  if (preset === 'last30') {
    return { preset: 'last30', start: toLocalDayKey(shiftLocalDays(today, -29)), end: todayKey }
  }
  if (preset === 'thisMonth') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1)
    return { preset: 'thisMonth', start: toLocalDayKey(start), end: todayKey }
  }
  if (preset === 'lastMonth') {
    const start = new Date(today.getFullYear(), today.getMonth() - 1, 1)
    const end = new Date(today.getFullYear(), today.getMonth(), 0)
    return { preset: 'lastMonth', start: toLocalDayKey(start), end: toLocalDayKey(end) }
  }
  if (preset === 'thisYear') {
    const start = new Date(today.getFullYear(), 0, 1)
    return { preset: 'thisYear', start: toLocalDayKey(start), end: todayKey }
  }
  return { preset: 'all', start: null, end: null }
}

/** 构造整月本地日期范围（若是当前月则截止到今天，避免覆盖未来日期）。 */
export function computeMonthRange(year, monthIndex, nowDate = new Date()) {
  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate())
  const start = new Date(year, monthIndex, 1)
  let end = new Date(year, monthIndex + 1, 0)
  if (end.getTime() > today.getTime()) end = today
  if (start.getTime() > today.getTime()) return null
  return {
    preset: 'custom',
    granularity: 'month',
    year,
    monthIndex,
    start: toLocalDayKey(start),
    end: toLocalDayKey(end),
  }
}

/** 构造整年本地日期范围（若是当前年则截止到今天）。 */
export function computeYearRange(year, nowDate = new Date()) {
  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate())
  const start = new Date(year, 0, 1)
  let end = new Date(year, 11, 31)
  if (end.getTime() > today.getTime()) end = today
  if (start.getTime() > today.getTime()) return null
  return {
    preset: 'custom',
    granularity: 'year',
    year,
    start: toLocalDayKey(start),
    end: toLocalDayKey(end),
  }
}

/** 按本地闭区间 [start, end]（YYYY-MM-DD）过滤会话列表；未设定起止时返回全量。 */
export function filterByDateRange(items, range, tab = 'unarchived') {
  const start = typeof range?.start === 'string' && range.start.trim() !== '' ? range.start.trim() : null
  const end = typeof range?.end === 'string' && range.end.trim() !== '' ? range.end.trim() : null
  if (!start && !end) return items
  const lo = start && end && start > end ? end : start
  const hi = start && end && start > end ? start : end
  return items.filter((item) => {
    const ms = itemTimestamp(tab, item)
    if (ms === null) return false
    const key = toLocalDayKey(ms)
    if (!key) return false
    if (lo && key < lo) return false
    if (hi && key > hi) return false
    return true
  })
}

export function dayGroup(ms) {
  if (ms === null) {
    return { key: 'time:unknown', label: '时间未知', rank: -Infinity, dayKey: null }
  }
  const date = new Date(ms)
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()
  const rank = year * 10000 + month * 100 + day
  const mm = String(month).padStart(2, '0')
  const dd = String(day).padStart(2, '0')
  const dayKey = `${year}-${mm}-${dd}`
  return {
    key: `time:${dayKey}`,
    label: `${year}年${month}月${day}日`,
    rank,
    dayKey,
  }
}

export function filterItems(items, query) {
  const needle = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (needle === '') return items
  return items.filter((item) => {
    const haystack = [
      item.displayTitle,
      item.title,
      item.summary,
      item.conversationId,
      item.entryId,
      item.projectId,
      item.projectTitle,
      item.projectPath,
      formatProjectLabel(item),
      ...(Array.isArray(item.tags) ? item.tags : []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return haystack.includes(needle)
  })
}

export function computeGroups(items, mode = 'project', tab = 'unarchived') {
  const map = new Map()
  for (const item of items) {
    let key
    let label
    let rank = 0
    let projectId = null
    let projectPath = null
    let dayKey = null
    if (mode === 'project') {
      projectId = item.projectId ?? null
      projectPath = item.projectPath ?? null
      key = projectId !== null ? `project:id:${projectId}` : 'project:unassigned'
      label = formatProjectLabel(item)
    } else {
      const day = dayGroup(itemTimestamp(tab, item))
      key = day.key
      label = day.label
      rank = day.rank
      dayKey = day.dayKey
    }
    let group = map.get(key)
    if (group === undefined) {
      group = { key, label, rank, projectId, projectPath, dayKey, items: [] }
      map.set(key, group)
    } else if (!group.projectPath && projectPath) {
      group.projectPath = projectPath
    }
    group.items.push(item)
  }
  const groups = [...map.values()]
  if (mode === 'time') {
    groups.forEach((group, index) => {
      group.order = index
    })
    groups.sort((left, right) => right.rank - left.rank || left.order - right.order)
  }
  return groups
}
