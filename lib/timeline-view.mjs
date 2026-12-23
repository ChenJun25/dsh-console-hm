
const text = value => typeof value === 'string' ? value : ''
const list = value => Array.isArray(value) ? value : []
const strings = value => list(value).filter(line => typeof line === 'string')
const timestamp = value => Number.isFinite(value) && value >= 0 ? value : 0
const rank = ['done', 'pending', 'paused', 'blocked', 'active']

function viewOf(ctx, sid, wire) {
  if (!sid) return null
  try {
    const sessions = ctx.sessions ?? ctx.get?.('sessions')
    const session = sessions?.get(sid)
    if (session) {
      if (session.id !== sid) return null
      const timeline = ctx.timeline ?? ctx.get?.('timeline')
      const state = timeline?.stateOf(session)
      if (state?.sessionId && state.sessionId !== sid) return null
      if (state?.view) return state.view
    }
  } catch {                          }
  return wire
}

function measureTree(tree, rows) {
  const children = new Map()
  let updatedAt = Math.max(timestamp(tree.createdAt), timestamp(tree.lastTaskUpdate))
  for (const task of list(tree.tasks)) {
    updatedAt = Math.max(updatedAt, timestamp(task.updatedAt))
    if (task.status === 'retired') continue
    const parent = task.parent ?? null
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(task)
  }
  let done = 0, total = 0
  function visit(parent, depth, inherited) {
    const group = children.get(parent)
    if (!group) return { status: 'pending', progress: 0, active: 0 }
    const weight = task => Number.isFinite(task.timeShare) && task.timeShare > 0 ? task.timeShare : 1
    const largest = group.reduce((n, t) => Math.max(n, weight(t)), 0)
    const sum = group.reduce((n, t) => n + weight(t) / largest, 0)
    let status = 'done', completed = 0, active = 0, pending = 0, blocked = 0
    for (const task of group) {
      const priority = text(task.priority) || inherited
      const at = rows?.length
      if (rows) rows.push(null)
      let item
      if (children.has(task.id)) {
        item = visit(task.id, depth + 1, priority)
      } else {
        const state = rank.includes(task.status) ? task.status : 'pending'
        const [n, count] = list(task.done)
        const fraction = Number.isFinite(n) && count > 0 ? Math.min(1, Math.max(0, n / count)) : 0
        item = { status: state, progress: state === 'done' ? 1 : fraction, active: state === 'active' ? 1 - fraction : 0 }
        total++
        if (state === 'done') done++
      }
      if (rows) rows[at] = {
        id: text(task.id), parent: parent ?? '', depth, title: text(task.title), status: item.status,
        progress: item.progress, active: item.active, description: text(task.description), note: text(task.note), details: text(task.details), priority,
      }
      if (rank.indexOf(item.status) > rank.indexOf(status)) status = item.status
      const share = weight(task) / largest
      completed += share * item.progress
      active += share / sum * item.active
      pending += share / sum * (item.pending ?? (item.status === 'pending' || item.status === 'paused' ? 1 - item.progress : 0))
      blocked += share / sum * (item.blocked ?? (item.status === 'blocked' ? 1 - item.progress : 0))
    }
    const progress = status === 'done' ? 1 : Math.min(0.9999, completed / sum)
    const rest = active + pending + blocked
    const part = (amount, fallback) => (rest ? amount / rest : Number(fallback)) * (1 - progress)
    return { status, progress, active: part(active, status === 'active'),
      blocked: part(blocked, status === 'blocked'), pending: part(pending, status === 'pending' || status === 'paused') }
  }
  const { status, progress, active } = visit(null, 0, '')
  return { id: text(tree.id), title: text(tree.title), description: text(tree.description), status, progress, active, done, total, updatedAt }
}

export function timelineSummary(ctx, sid, wire) {
  try {
    const view = viewOf(ctx, sid, wire)
    const tree = view?.trees?.find(t => t.id === view.activeTreeId)
    return tree ? measureTree(tree) : null
  } catch { return null }
}

export function timelineView(ctx, sid, wire, requested) {
  const empty = { available: false, selectedTree: '', trees: [], tasks: [], reports: [] }
  try {
    const view = viewOf(ctx, sid, wire)
    if (!Array.isArray(view?.trees)) return empty
    const selection = text(requested) || view.activeTreeId
    const selectedTree = view.trees.some(tree => tree.id === selection) ? selection : ''
    const tasks = []
    const trees = view.trees.map(tree => measureTree(tree, tree.id === selectedTree ? tasks : null))
    const reports = list(view.reports).map(r => ({
      id: text(r.id), level: timestamp(r.level), start: timestamp(r.start), end: timestamp(r.end),
      progress: strings(r.summary?.progress), uncertainties: strings(r.summary?.uncertainties),
      userActions: strings(r.summary?.userActions),
    })).sort((a, b) => b.end - a.end)
    return { available: true, selectedTree, trees, tasks, reports }
  } catch { return empty }
}

export function taskSnapshot(ctx, sid, wire, treeId, taskId) {
  const view = viewOf(ctx, sid, wire)
  const tree = list(view?.trees).find(t => t.id === treeId)
  const raw = list(tree?.tasks).find(t => t.id === taskId && t.status !== 'retired')
  if (!raw) throw new Error('任务不存在或已移除')
  const rows = []
  measureTree(tree, rows)
  const task = rows.find(t => t.id === taskId)
  if (!task) throw new Error('任务已移除')
  const discussions = list(view.annotations).filter(a =>
    a.target?.kind === 'task' && a.target.tree === treeId && a.target.task === taskId
  ).map(a => ({ id: text(a.id), at: timestamp(a.createdAt), message: text(a.text),
    reply: text(a.reply?.text), repliedAt: timestamp(a.reply?.createdAt) }))
  const history = list(raw.history).filter(r => Number.isFinite(r.at)).map(r => ({
    at: timestamp(r.at), title: text(r.title), status: text(r.status), progress: r.progress,
    note: text(r.note), details: text(r.details), priority: text(r.priority), weight: r.weight,
  })).reverse()
  return { treeId, treeTitle: text(tree.title), task, weight: raw.timeShare, ownPriority: text(raw.priority),
    steps: rows.some(t => t.parent === taskId) ? '' : list(raw.done).join(' / '), discussions, history }
}
