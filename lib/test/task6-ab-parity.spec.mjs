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
    method: 'POST', body: JSON.stringify({ op: 'detail', payload: { sessionId: 's-task6' } })
  }))
  return r.json()
}

const start = (seq, time) => ({ type: 'turn/start', seq, time: time || T0, data: { turn: 1 } })
const u = (seq, text, time) => ({ type: 'user/message', seq, time,
  data: { turn: 1, source: { kind: 'user', rpcId: 'r-' + seq }, content: [{ type: 'text', text }] } })
const a = (seq, step, text, time) => ({ type: 'assistant/message', seq, time,
  data: { turn: 1, step, stream: [{ type: 'text-chunks', texts: [text] }],
    message: { content: [{ type: 'text', text }] } } })
const thinkOnly = (seq, step, text, time) => ({ type: 'assistant/message', seq, time,
  data: { turn: 1, step, message: { content: [{ type: 'reasoning', text }] } } })
const call = (seq, step, name, time) => ({ type: 'tool/call', seq, time,
  data: { turn: 1, step, name, arguments: JSON.stringify({ command: 'ls' }) } })
const res = (seq, step, text, time, isErr) => ({ type: 'tool/result', seq, time,
  data: { turn: 1, step, name: 'bash', isError: !!isErr, message: { content: [{ type: 'text', text }] } } })

test('① 只有 reasoning/tool、尚无正文时 steer ⇒ 并卡，思考与工具都留在这一张上', async () => {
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
  assert.equal(d.turns.length, 1, '轮未结束 ⇒ 插话并卡（第 4543 节）')
  const t = d.turns[0]
  assert.deepEqual(t.prompts, ['第一问', '中途追问'], '两条提问同一张卡')
  assert.ok((t.thinks || []).some((x) => String(x).length > 0), 'reasoning 没丢')
  assert.equal(t.tools.length, 1, 'tool/call 只有一张，不重复')
  assert.equal(t.response, '追问的答')
})

test('② 已有正文时 steer 同样并卡（不再有两张卡）', async () => {
  const events = [
    start(1),
    u(2, '第一问', T0 + 1000),
    a(3, 1, '第一答', T0 + 2000),
    u(4, '中途追问', T0 + 3000),
    a(5, 2, '追问的答', T0 + 4000)
  ]
  const d = (await detail(events, [])).result
  assert.equal(d.turns.length, 1)
  assert.deepEqual(d.turns[0].prompts, ['第一问', '中途追问'])
  assert.equal(d.turns[0].response, '第一答\n\n追问的答', '两段正文按序拼接')
})

test('③ 红线：正文前连问不切（turns=1、prompts 两条）', async () => {
  const events = [
    start(1),
    u(2, 'a', T0 + 1000),
    u(3, 'b', T0 + 1500),
    a(4, 1, 'y', T0 + 2000)
  ]
  const d = (await detail(events, [])).result
  assert.equal(d.turns.length, 1)
  assert.deepEqual(d.turns[0].prompts, ['a', 'b'])
})

test('④a 工具运行中 steer：result 回填同一段的工具卡并收 done', async () => {
  const events = [
    start(1),
    u(2, '第一问', T0 + 1000),
    a(3, 1, '第一答', T0 + 2000),
    call(4, 1, 'bash', T0 + 2100),
    u(5, '追问', T0 + 3000),
    res(6, 1, 'ok-结果', T0 + 4000)
  ]
  const d = (await detail(events, [])).result
  assert.equal(d.turns.length, 1)
  assert.equal(d.turns[0].tools.length, 1, '一张工具卡，不因插话分裂')
  assert.equal(d.turns[0].tools[0].state, 'done', 'result 必须收掉 run 态')
  assert.ok(d.turns[0].tools[0].result.indexOf('ok-结果') >= 0, '结果正文回填')
})

test('④b 同口径 isError：回填 err 而不是 done', async () => {
  const events = [
    start(1),
    u(2, '第一问', T0 + 1000),
    a(3, 1, '第一答', T0 + 2000),
    call(4, 1, 'bash', T0 + 2100),
    u(5, '追问', T0 + 3000),
    res(6, 1, '炸了', T0 + 4000, true)
  ]
  const d = (await detail(events, [])).result
  assert.equal(d.turns[0].tools[0].state, 'err')
  assert.ok(d.turns[0].tools[0].result.indexOf('炸了') >= 0)
})

test('⑤ 同毫秒两条追问：工具卡不重复，且 live 判同源不发', async () => {
  const events = [
    start(1),
    u(2, '第一问', T0 + 1000),
    a(3, 1, '第一答', T0 + 2000),
    u(4, '追问', T0 + 3000),
    u(5, '紧跟着再问', T0 + 3000),
    call(6, 2, 'bash', T0 + 3500),
    res(7, 2, 'ok', T0 + 4000)
  ]
  const d = (await detail(events, [], { get: () => ({ log: events }) })).result
  assert.equal(d.full, true)
  assert.equal(d.turns.length, 1, '同毫秒两条追问也并卡')
  const t = d.turns[0]
  assert.deepEqual(t.prompts, ['第一问', '追问', '紧跟着再问'], '三条提问一条不丢')
  assert.equal(t.tools.length, 1, '只有一张工具卡')
  assert.equal(Object.prototype.hasOwnProperty.call(d, 'live'), false,
    'live 只有工具没正文、且已折进未定稿的末轮 ⇒ 不发 base.live（第 4553 节）')
  assert.equal(d.running, true, 'running 不受影响（轮询照旧）')
})

test('⑥ 反例护栏：live 是还没折进 turns 的新内容 ⇒ 照旧下发', async () => {
  const pageEvents = [start(1), u(2, '第一问', T0 + 1000), a(3, 1, '第一答', T0 + 2000)]
  const logEvents = pageEvents.concat([u(4, '中途追问', T0 + 3000), a(5, 2, '追问的答', T0 + 4000)])
  const d = (await detail(pageEvents, [], { get: () => ({ log: logEvents }) })).result
  assert.equal(d.turns.length, 1)
  assert.equal(d.turns[0].response, '第一答')
  assert.ok(d.live, '新内容还不在 turns 里 ⇒ 必须照发（宁可多下一份）')
  assert.equal(d.live.text, '追问的答')
  assert.equal(d.live.startedMs, T0 + 3000, 'live 窗口起点 = 那条 steer')
})

test('⑦ hasProcContent：只发过言（k=p 段标）不算过程内容 ⇒ live 照发', async () => {
  const pageEvents = [
    start(1),
    u(2, '第一问', T0 + 1000),
    a(3, 1, '第一答', T0 + 2000),
    u(4, '追问', T0 + 3000)
  ]
  const logEvents = pageEvents.concat([a(5, 2, '追问的答', T0 + 4000)])
  const d = (await detail(pageEvents, [], { get: () => ({ log: logEvents }) })).result
  const t = d.turns[0]
  assert.ok((t.steps || []).some((s) => s.k === 'p'), '插话会留 k:p 段标（第 1758 节）')
  assert.equal((t.steps || []).some((s) => s.k !== 'p'), false, '这一轮没有真正的过程步骤')
  assert.equal(t.tools.length, 0)
  assert.ok(d.live, '末轮只有正文没有过程 ⇒ live 该照发（否则末轮后续内容被吞）')
  assert.equal(d.live.text, '追问的答')
})
