import assert from 'node:assert/strict'
import test from 'node:test'
import { timelineView, timelineSummary } from '../timeline-view.mjs'

const task = (id, status, fields = {}) => ({
  id, parent: null, title: id, description: '范围', status, done: [0, 1], timeShare: 1,
  note: '说明', details: '详情', updatedAt: 300, priority: null, history: ['private'], ...fields,
})
const first = { id: 'old', title: '旧树', createdAt: 50, tasks: [task('end', 'done')] }
const selected = { id: 'new', title: '当前树', createdAt: 100, description: '示例', tasks: [
  task('partial', 'active', { parent: 'group', done: [1, 4], timeShare: 2 }),
  task('group', 'pending', { timeShare: 3, priority: 'P1' }),
  task('idle', 'paused', { parent: 'group', priority: 'P0' }),
  task('finished', 'done'), task('deleted', 'retired', { timeShare: 999, updatedAt: 500 }),
] }
const report = (id, end) => ({ id, start: 2, end, level: 1, contextSeq: 10, children: ['private'],
  summary: { progress: ['一'], uncertainties: [], userActions: ['二'], context: 'private' } })
const view = { trees: [first, selected], activeTreeId: 'new', reports: [report('a', 10), report('b', 15)],
  annotations: ['private'], error: 'private' }
const sid = 'test-session'
const session = { id: sid }
const state = { sessionId: sid, view, calls: ['private'] }
const ctx = { sessions: { get: id => id === sid ? session : undefined }, timeline: { stateOf: s => s === session ? state : null } }

test('按 activeTreeId 选树，深度优先、忽略退役、继承优先级、只计算有效叶任务', () => {
  const value = timelineView(ctx, sid)
  assert.equal(value.available, true)
  assert.equal(value.selectedTree, 'new')
  assert.deepEqual(value.tasks.map(t => [t.id,t.parent,t.depth,t.priority]), [
    ['group','',0,'P1'], ['partial','group',1,'P1'], ['idle','group',1,'P0'], ['finished','',0,''],
  ])
  assert.equal(value.tasks[0].status, 'active')
  assert.equal(value.tasks[0].progress, 1/6)
  assert.equal(value.tasks[1].progress, 0.25)
  const summary = timelineSummary(ctx, sid)
  assert.deepEqual(summary, value.trees[1])
  assert.ok(Math.abs(value.tasks[0].active - 0.5) < 1e-12)
  assert.equal(value.trees[1].active, summary.active)
  assert.ok(Math.abs(value.tasks[1].active - 0.75) < 1e-12)
  const { active, ...measured } = summary
  assert.deepEqual(measured, {id:'new',title:'当前树',description:'示例',updatedAt:500,status:'active',done:1,total:3,progress:0.375})
  assert.ok(Math.abs(active - 0.375) < 1e-12, 'active weight equals 0.375 within double rounding')
  assert.deepEqual(value.reports.map(r => r.id), ['b','a'])
  assert.deepEqual(value.reports[0], {id:'b',level:1,start:2,end:15,progress:['一'],uncertainties:[],userActions:['二']})
  assert.doesNotMatch(JSON.stringify(value), /private|history|contextSeq|annotations/)
  assert.deepEqual(view.reports.map(r => r.id), ['a','b'])
})

test('浏览指定旧树不写回；没有活动树或指定树已删除时不读其它树的任务', () => {
  const previous = timelineView(ctx, sid, undefined, 'old')
  assert.equal(previous.selectedTree,'old')
  assert.equal(previous.trees[0].progress,1)
  assert.deepEqual(previous.tasks.map(t=>t.id),['end'])
  assert.equal(view.activeTreeId,'new')
  assert.deepEqual(timelineView(ctx, sid, undefined, 'missing').tasks, [])
  const orphan = { ...view, activeTreeId:null }
  assert.equal(timelineSummary({}, sid, orphan),null)
  assert.equal(timelineView({}, sid, orphan).reports.length,2)
})

test('冷态复用同会话投影；无插件、服务异常、跨会话、缺少树均安全降级', () => {
  assert.deepEqual(timelineView({},sid,view),timelineView(ctx,sid))
  assert.deepEqual(timelineView({get: k => ctx[k]}, sid),timelineView(ctx,sid))
  for (const unavailable of [{}, {get(){throw new Error('private')}},
    { ...ctx, sessions: {get: () => ({id:'other'})} },
    { ...ctx, timeline: {stateOf: () => ({...state,sessionId:'other'})} },
    { ...ctx, timeline: {stateOf(){throw new Error('private')}} },
  ]) {
    assert.deepEqual(timelineView(unavailable,sid),{available:false,selectedTree:'',trees:[],tasks:[],reports:[]})
    assert.equal(timelineSummary(unavailable,sid),null)
  }
  assert.deepEqual(timelineView({},sid,{trees:[],reports:[]}),{available:true,selectedTree:'',trees:[],tasks:[],reports:[]})
})

test('完成上限、极端权重、空树、阻塞和暂停状态与客户端一致', () => {
  function measure(tasks) { return timelineSummary({},sid,{trees:[{...selected,tasks}],activeTreeId:'new'}) }
  assert.equal(measure([]).status,'pending')
  assert.equal(measure([task('a','paused'),task('b','blocked')]).status,'blocked')
  assert.equal(measure([task('a','pending'),task('b','paused')]).status,'paused')
  assert.equal(measure([task('a','retired')]).total,0)
  const almost = measure([task('a','done',{timeShare:1e308}),task('b','active')])
  assert.equal(almost.progress,0.9999)
  assert.equal(almost.active,1-almost.progress)
  assert.equal(measure([task('a','blocked'),task('b','active')]).active,0.5)
})
