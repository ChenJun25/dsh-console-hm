import crypto from 'node:crypto'

const REQUESTS = {
  resume: '继续所选范围内的任务，保留进度。先检查阻塞依赖，再将可执行叶任务设为进行中。',
  pause: '请在安全节点暂停此范围内进行中或待开始的任务，并记录原因。保留已保存的进度和现有阻塞状态。如果还有用户要求的其他工作，请继续处理，否则结束本轮。',
}
const REPLY = '记录任务状态的变化，再使用回复引用通过 timeline_reply 说明结果或阻碍。'

export function controlPrompt(result) {
  const annotation = result.annotation
  const target = annotation.target
  const ctx = result.context && typeof result.context === 'object' ? result.context : {}
  const plan = target.tree
  const heading = typeof ctx.treeTitle === 'string' && ctx.treeTitle ? `${ctx.treeTitle} (${plan})` : plan
  const lines = [`计划: ${heading}`, `回复引用: ${annotation.id}`]
  if (target.kind === 'task') lines.unshift(`任务: ${ctx.taskTitle ? ctx.taskTitle + ' (' + target.task + ')' : target.task}`)
  if (result.action === 'annotate') return ['时间线 · 讨论', lines.join('\n'),
    '请在安全节点处理用户留言，使用回复引用通过 timeline_reply 保存结果，然后继续当前工作。',
    `用户留言:\n${annotation.text}`].join('\n\n')
  return ['时间线 · 工作控制', lines.join('\n'), `${annotation.text}\n${REPLY}`].join('\n\n')
}

export async function requestTimelineControl(ctx, ctl, input) {
  const sid = String(input && input.sessionId || '')
  const treeId = String(input && input.treeId || '')
  const intent = String(input && input.action || '')
  if (!sid) throw new Error('缺少 sessionId')
  if (!treeId) throw new Error('缺少任务树')
  const timeline = ctx && (ctx.timeline ?? ctx.get?.('timeline'))
  if (!timeline || typeof timeline.edit !== 'function') throw new Error('当前电脑端不支持任务控制')
  const task = input.taskId
  const target = task ? { kind: 'task', tree: treeId, task } : { kind: 'tree', tree: treeId }
  if (task && intent === 'priority') {
    const priority = input.text === '' ? null : input.text
    if (![null,'P0','P1','P2','P3'].includes(priority)) throw new Error('无效优先级')
    const saved = await timeline.edit({ action: 'priority', sessionId: sid, tree: treeId, task, priority })
    if (saved?.action !== 'priority') throw new Error('优先级未确认')
    return { action: intent, dispatched: true, delivery: 'accepted' }
  }
  const discussion = task && intent === 'annotate'
  if (!discussion && intent !== 'resume' && intent !== 'pause') throw new Error('不支持的任务控制')
  const text = discussion ? String(input.text || '').trim() : REQUESTS[intent]
  if (!text || text.length > 4000) throw new Error('讨论内容应为 1 至 4000 字')
  if (!ctl || typeof ctl.prompt !== 'function') throw new Error('sessionController.prompt 不可用')
  const id = 'note-' + crypto.randomBytes(8).toString('hex')
  const result = await timeline.edit(discussion ? { action:'annotate', sessionId:sid, target, id, text } :
    { action:'control', sessionId:sid, target, id, intent, text })
  if (!result?.annotation || result.action !== (discussion ? 'annotate' : 'control')) throw new Error('未确认保存')
  const saved = discussion ? intent : result.annotation.control.action
  if (!discussion && !result.dispatch) return { action: saved, dispatched: false, delivery: result.annotation.control.delivery }
  let delivery = 'accepted'
  try {
    const projection = await ctl.projections({ sessionId: sid }, AbortSignal.timeout(15000))
    const tb = projection && projection.values && projection.values.turnBoundary
    const running = !!tb && typeof tb === 'object' && Number(tb.openTurnStartSeq) > 0
    const receipt = await ctl.prompt({
      requestId: crypto.randomUUID(), sessionId: sid, mode: running ? 'steer' : 'queue',
      content: [{ type: 'text', text: controlPrompt(result) }],
    }, AbortSignal.timeout(20000))
    if (!receipt?.accepted) delivery = 'unknown'
  } catch { delivery = 'unknown' }
  if (discussion) return { action: saved, dispatched: true, delivery }
  let recorded = true
  try { await timeline.edit({ action: 'delivery', sessionId: sid, id: result.annotation.id, delivery }) } catch { recorded = false }
  return { action: saved, dispatched: true, delivery, recorded }
}
