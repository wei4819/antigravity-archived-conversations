import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blocksDestructive,
  computeDatePresetRange,
  computeGroups,
  computeMonthRange,
  computeYearRange,
  dayGroup,
  filterByDateRange,
  filterItems,
  formatProjectLabel,
  formatTimeOfDay,
  itemTimestamp,
  toLocalDayKey,
} from '../lib/grouping.mjs'

test('按时间精确到天倒序排列且未知时间置后；统一按最后会话时间分组；默认按项目分组', () => {
  const tOld = new Date(2026, 9, 5, 10, 30).toISOString()
  const tNew1 = new Date(2026, 11, 10, 9, 15).toISOString()
  const tNew2 = new Date(2026, 11, 10, 18, 45).toISOString()
  const tMovedLater = new Date(2026, 11, 18, 12, 0).toISOString()

  const items = [
    { conversationId: 'c1', displayTitle: '旧对话', projectId: 'abcdef12-3456', projectTitle: null, updateTime: tOld, movedAt: tMovedLater },
    { conversationId: 'c2', displayTitle: '新对话早', projectId: 'proj-named-1', projectTitle: '核心项目', updateTime: tNew1 },
    { conversationId: 'c4', displayTitle: '新对话晚', projectId: 'proj-named-1', projectTitle: '核心项目', updateTime: tNew2 },
    { conversationId: 'c3', displayTitle: '无时间', projectId: null, projectTitle: null, updateTime: null, createTime: null },
  ]

  // 即使在 trash 标签页也按最后会话时间（updateTime）而非 movedAt 分组
  assert.equal(itemTimestamp('trash', items[0]), Date.parse(tOld))

  const timeGroups = computeGroups(items, 'time', 'trash')
  assert.deepEqual(timeGroups.map(g => g.key), ['time:2026-12-10', 'time:2026-10-05', 'time:unknown'])
  assert.equal(timeGroups[0].label, '2026年12月10日')
  assert.equal(timeGroups[0].items.length, 2)
  assert.equal(timeGroups[1].label, '2026年10月5日')
  assert.equal(dayGroup(null).key, 'time:unknown')

  const projectGroups = computeGroups(items, 'project', 'unarchived')
  assert.deepEqual(projectGroups.map(g => g.key), ['project:id:abcdef12-3456', 'project:id:proj-named-1', 'project:unassigned'])
  assert.deepEqual(computeGroups(items).map(g => g.key), projectGroups.map(g => g.key), '默认分类方式应为按项目')
  assert.equal(formatProjectLabel(items[0]), '项目 · abcdef12')
  assert.equal(formatProjectLabel(items[1]), '核心项目')
  assert.equal(formatProjectLabel(items[3]), '未分组')
  assert.match(formatTimeOfDay(tNew2, 'zh-CN'), /18:45/)
})

test('日期预设、按月/按年区间与连续日期范围过滤', () => {
  const now = new Date(2026, 11, 18, 16, 0) // 2026-12-18
  assert.equal(toLocalDayKey(now), '2026-12-18')

  assert.deepEqual(computeDatePresetRange('all', now), { preset: 'all', start: null, end: null })
  assert.deepEqual(computeDatePresetRange('today', now), { preset: 'today', start: '2026-12-18', end: '2026-12-18' })
  assert.deepEqual(computeDatePresetRange('yesterday', now), { preset: 'yesterday', start: '2026-12-17', end: '2026-12-17' })
  assert.deepEqual(computeDatePresetRange('last7', now), { preset: 'last7', start: '2026-12-12', end: '2026-12-18' })
  assert.deepEqual(computeDatePresetRange('last30', now), { preset: 'last30', start: '2026-11-19', end: '2026-12-18' })
  assert.deepEqual(computeDatePresetRange('thisMonth', now), { preset: 'thisMonth', start: '2026-12-01', end: '2026-12-18' })
  assert.deepEqual(computeDatePresetRange('lastMonth', now), { preset: 'lastMonth', start: '2026-11-01', end: '2026-11-30' })
  assert.deepEqual(computeDatePresetRange('thisYear', now), { preset: 'thisYear', start: '2026-01-01', end: '2026-12-18' })

  const novRange = computeMonthRange(2026, 10, now)
  assert.equal(novRange.start, '2026-11-01')
  assert.equal(novRange.end, '2026-11-30')
  const decRange = computeMonthRange(2026, 11, now)
  assert.equal(decRange.end, '2026-12-18', '当前月截止到今天')

  const year2025 = computeYearRange(2025, now)
  assert.equal(year2025.start, '2025-01-01')
  assert.equal(year2025.end, '2025-12-31')
  const year2026 = computeYearRange(2026, now)
  assert.equal(year2026.end, '2026-12-18', '当前年截止到今天')

  const items = [
    { conversationId: 'd1', updateTime: new Date(2026, 11, 12, 8, 0).toISOString() },
    { conversationId: 'd2', updateTime: new Date(2026, 11, 15, 14, 0).toISOString() },
    { conversationId: 'd3', updateTime: new Date(2026, 11, 18, 22, 0).toISOString() },
    { conversationId: 'd4', updateTime: new Date(2026, 10, 20, 10, 0).toISOString() },
    { conversationId: 'd5', updateTime: null, createTime: null },
  ]

  assert.equal(filterByDateRange(items, { start: null, end: null }).length, 5, '全部日期返回所有会话')
  assert.deepEqual(
    filterByDateRange(items, { start: '2026-12-15', end: '2026-12-15' }).map(i => i.conversationId),
    ['d2'],
    '单日筛选精确匹配当天',
  )
  assert.deepEqual(
    filterByDateRange(items, { start: '2026-12-12', end: '2026-12-18' }).map(i => i.conversationId),
    ['d1', 'd2', 'd3'],
    '连续多日区间闭区间包含首尾',
  )
  assert.deepEqual(
    filterByDateRange(items, { start: '2026-12-18', end: '2026-12-12' }).map(i => i.conversationId),
    ['d1', 'd2', 'd3'],
    '起止反序时自动归一化',
  )
})

test('关键词筛选与活跃/当前对话保护判断', () => {
  const items = [
    { conversationId: 'id-1', displayTitle: '构建插件', projectId: 'p1', projectTitle: 'Antigravity', tags: ['plugin'], running: false, isCurrent: false },
    { conversationId: 'id-2', displayTitle: '日常笔记', projectId: null, projectTitle: null, tags: [], running: true, isCurrent: false },
  ]
  assert.equal(filterItems(items, 'antigravity').length, 1)
  assert.equal(filterItems(items, 'plugin').length, 1)
  assert.equal(filterItems(items, '不存在').length, 0)

  assert.equal(blocksDestructive(items[0]), false)
  assert.equal(blocksDestructive(items[1]), true)
  assert.equal(blocksDestructive({ running: false, isCurrent: true }), true)
})
