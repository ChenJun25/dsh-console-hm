import test from 'node:test'
import assert from 'node:assert/strict'

const T0 = 1791731571562

function mockCtx(ctl, sessions) {
  const routes = {}
  const conn = { fetch: { register: (route) => { routes[route.path] = route; return () => {} } } }
  const ctx = {
    get: (n) => (n === 'connection' ? conn : n === 'sessionController' ? ctl : n === 'sessions' ? sessions : null),
    on: () => () => {},
    effect: () => () => {}
  }
  return { ctx, routes }
}

function mockCtl(events, outline) {
  return {
    projections: async () => ({ asOfSeq: 99, values: { title: 't', turnOutline: outline || [] } }),
    page: async () => ({ records: events.map((e) => ({ type: 'event', event: e })) }),
    list: async () => ({ items: [] })
  }
}

async function detail(events, outline, sessions) {
  const { ctx, routes } = mockCtx(mockCtl(events, outline), sessions || null)
  const { apply } = await import('../index.js?t=' + Math.random())
  apply(ctx, { port: 0 })
  const r = await routes['/api/dsh-console/cmd'].fetch(new Request('http://x', {
    method: 'POST', body: JSON.stringify({ op: 'detail', payload: { sessionId: 's-task2' } })
  }))
  return r.json()
}

const start = (seq) => ({ type: 'turn/start', seq, time: T0, data: { turn: 1 } })
const u = (seq, text, time) => ({ type: 'user/message', seq, time,
  data: { turn: 1, source: { kind: 'user', rpcId: 'r-' + seq }, content: [{ type: 'text', text }] } })
const a = (seq, step, text, time, stream) => ({ type: 'assistant/message', seq, time,
  data: { turn: 1, step, stream: stream || [{ type: 'text-chunks', texts: [text] }],
    message: { content: [{ type: 'text', text }] } } })
const thinkOnly = (seq, step, text, time) => ({ type: 'assistant/message', seq, time,
  data: { turn: 1, step, message: { content: [{ type: 'reasoning', text }] } } })
const call = (seq, step, name, time) => ({ type: 'tool/call', seq, time,
  data: { turn: 1, step, name, arguments: JSON.stringify({ command: 'ls' }) } })
const res = (seq, step, text, time) => ({ type: 'tool/result', seq, time,
  data: { turn: 1, step, name: 'bash', message: { content: [{ type: 'text', text }] } } })

test('① 助手已有活动（只有思考+工具、还没正文）时 steer ⇒ 并进同一张卡', async () => {
  const events = [
    start(1),
    u(2, '第一问', T0 + 1000),
    thinkOnly(3, 1, '先想一下', T0 + 2000),
    call(4, 1, 'bash', T0 + 2100),
    u(5, '中途追问', T0 + 3000),
    a(6, 2, '追问的答', T0 + 4000)
  ]
  const d = (await detail(events, [])).result
  assert.equal(d.full, true, '走了全量折叠通道')
  assert.equal(d.turns.length, 1, '第 4543 节起：轮还没结束 ⇒ steer 并进同一张卡')
  const t = d.turns[0]
  assert.deepEqual(t.prompts, ['第一问', '中途追问'], '两条提问都在同一张卡上')
  assert.ok((t.thinks || []).some((x) => String(x).length > 0), '思考没丢')
  assert.equal(t.tools.length, 1, '工具卡也在这一张卡上')
  assert.equal(t.response, '追问的答', '正文取最后一段（前一段此时还没产出）')
})

test('② 红线：没有任何助手事件时的连问仍同卡', async () => {
  const events = [
    start(1),
    u(2, 'a', T0 + 1000),
    u(3, 'b', T0 + 1500),
    a(4, 1, 'y', T0 + 2000)
  ]
  const d = (await detail(events, [])).result
  assert.equal(d.turns.length, 1, '正文前连问不切（turn-prompt-images.spec ① 的）')
  assert.deepEqual(d.turns[0].prompts, ['a', 'b'])
  assert.equal(d.turns[0].response, 'y')
})

test('③ 工具运行中 steer：result 回填同一段的工具卡并收终态', async () => {
  const events = [
    start(1),
    u(2, '第一问', T0 + 1000),
    a(3, 1, '第一答', T0 + 2000),
    call(4, 1, 'bash', T0 + 2100),
    u(5, '追问', T0 + 3000),
    res(6, 1, 'ok-结果', T0 + 4000)
  ]
  const d = (await detail(events, [])).result
  assert.equal(d.turns.length, 1, '插话不造新段')
  const t = d.turns[0]
  assert.equal(t.tools.length, 1, '只有一张工具卡')
  assert.equal(t.tools[0].state, 'done', 'result 必须收掉 run 态（不能停在运行中）')
  assert.ok(t.tools[0].result.indexOf('ok-结果') >= 0, '结果正文回填到位')
  assert.equal(t.response, '第一答', '正文仍是最后一段有内容的回复')
})

test('④ live 窗口与末轮是同一段时：不发 base.live（关掉 App 兜底卡）', async () => {
  const events = [
    start(1),
    u(2, '第一问', T0 + 1000),
    a(3, 1, '第一答', T0 + 2000),
    u(4, '中途追问', T0 + 3000),
    a(5, 2, '追问的答', T0 + 4000),
    call(6, 2, 'bash', T0 + 4500),
    res(7, 2, 'ok', T0 + 5000)
  ]
  const d = (await detail(events, [], { get: () => ({ log: events }) })).result
  assert.equal(d.full, true)
  assert.equal(d.turns.length, 1, '插话并卡 ⇒ 只有一张')
  const t = d.turns[0]
  assert.deepEqual(t.prompts, ['第一问', '中途追问'])
  assert.equal(t.response, '第一答\n\n追问的答', '两段正文按序拼接')
  assert.ok(t.tools.length > 0 || t.steps.length > 0, '末轮已折进过程内容')
  assert.equal(Object.prototype.hasOwnProperty.call(d, 'live'), false,
    'live 与末轮同源 ⇒ 不下发 base.live（App 的 liveCardFallback 随之关闭，同一屏只剩一张卡）')
  assert.equal(d.running, true, 'running 不动：轮询该继续还继续')
})

test('⑤ 反例：live 是还没折进 turns 的新内容 ⇒ live 照旧下发', async () => {

  const pageEvents = [
    start(1),
    u(2, '第一问', T0 + 1000),
    a(3, 1, '第一答', T0 + 2000)
  ]
  const logEvents = pageEvents.concat([
    u(4, '中途追问', T0 + 3000),
    a(5, 2, '追问的答', T0 + 4000)
  ])
  const d = (await detail(pageEvents, [], { get: () => ({ log: logEvents }) })).result
  assert.equal(d.turns.length, 1)
  assert.equal(d.turns[0].response, '第一答')
  assert.ok(d.live, 'live 的内容还不在 turns 里 ⇒ 必须照发（否则新内容被吞）')
  assert.equal(d.live.text, '追问的答')
  assert.equal(d.live.startedMs, T0 + 3000, 'live 窗口起点 = 那条 steer 消息')
  assert.equal(d.running, true)
})