import test from 'node:test'
import assert from 'node:assert/strict'

function mockCtx(ctl) {
  const routes = {}
  const conn = { fetch: { register: (route) => { routes[route.path] = route; return () => {} } } }
  const ctx = {
    get: (n) => (n === 'connection' ? conn : n === 'sessionController' ? ctl : null),
    on: () => () => {},
    effect: () => () => {}
  }
  return { ctx, routes }
}

function mockCtl(events) {
  return {
    projections: async () => ({ asOfSeq: 99, values: { title: 't', turnOutline: [] } }),
    page: async () => ({ records: events.map((e) => ({ type: 'event', event: e })) }),
    list: async () => ({ items: [] })
  }
}

async function detailOf(events) {
  const { ctx, routes } = mockCtx(mockCtl(events))
  const mod = await import('../index.js?t=' + Math.random())
  mod.apply(ctx, { port: 0 })
  const r = await routes['/api/dsh-console/cmd'].fetch(new Request('http://x', {
    method: 'POST', body: JSON.stringify({ op: 'detail', payload: { sessionId: 's-seg' } })
  }))
  return (await r.json()).result || {}
}

const u = (seq, time, turn, text) => ({ type: 'user/message', seq, time, data: { turn, content: [{ type: 'text', text }] } })
const a = (seq, time, turn, step, text) => ({ type: 'assistant/message', seq, time, data: { turn, step, message: { content: [{ type: 'text', text }] } } })
const tool = (seq, time, turn, step, name) => ({ type: 'tool/call', seq, time, data: { turn, step, name, input: {} } })

test('① 同一 DSH 轮里「回复之后再追问」⇒ 并进同一张卡，提问与回复都按序累积', async () => {
  const d = await detailOf([
    { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
    u(2, 2, 1, '第一问'),
    a(3, 3, 1, 1, '第一答'),
    u(4, 4, 1, '中途追问'),
    a(5, 5, 1, 2, '追问的答'),
    { type: 'turn/end', seq: 6, time: 6, data: { turn: 1 } }
  ])
  assert.equal(d.full, true, '走的应是全文（page）通道')
  assert.equal(d.turns.length, 1, '一个 DSH 轮就是一张卡（第 4543 节起插话不拆段）')
  const t = d.turns[0]
  assert.equal(t.turn, 1, '真实轮号原样保留')
  assert.deepEqual(t.prompts, ['第一问', '中途追问'], '两条提问按序落在同一张卡上')
  assert.equal(t.response, '第一答\n\n追问的答', '两段回复按序拼接，不丢内容')
})

test('② 红线：一轮里连着两条提问、之后才有回复 ⇒ 仍同卡（不许切）', async () => {
  const d = await detailOf([
    { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
    u(2, 2, 1, 'a'),
    u(3, 3, 1, 'b'),
    a(4, 4, 1, 1, 'y'),
    { type: 'turn/end', seq: 5, time: 5, data: { turn: 1 } }
  ])
  assert.equal(d.turns.length, 1, '正文之前的连续提问不切段')
  assert.equal(d.turns[0].prompts.length, 2, '两条提问仍在同一轮')
  assert.equal(d.turns[0].turn, 1, '没切段 ⇒ 真实轮号与老行为逐字一致')
})

test('③ 插话之后的 tool 仍归这一轮（不再有「新段」可归）', async () => {
  const d = await detailOf([
    { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
    u(2, 2, 1, '第一问'),
    a(3, 3, 1, 1, '第一答'),
    u(4, 4, 1, '追问'),
    tool(5, 5, 1, 2, 'bash'),
    { type: 'turn/end', seq: 6, time: 6, data: { turn: 1 } }
  ])
  assert.equal(d.turns.length, 1, '插话不造新轮')
  const t = d.turns[0]
  assert.equal(t.tools.length, 1, '追问之后的工具仍挂在同一张卡上')
  assert.equal(t.tools[0].name, 'bash')
  assert.ok(t.startedMs > 0, '整张卡的起点仍是它首事件的时间')
})

test('④ 连续追问两次 ⇒ 仍一张卡，三条提问全在、三段回复按序拼接', async () => {
  const d = await detailOf([
    { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
    u(2, 2, 1, 'A'),
    a(3, 3, 1, 1, 'a'),
    u(4, 4, 1, 'B'),
    a(5, 5, 1, 2, 'b'),
    u(6, 6, 1, 'C'),
    a(7, 7, 1, 3, 'c'),
    { type: 'turn/end', seq: 8, time: 8, data: { turn: 1 } }
  ])
  assert.equal(d.turns.length, 1, '两次插话也还是同一轮')
  assert.deepEqual(d.turns[0].prompts, ['A', 'B', 'C'], '三条提问一条不丢')
  assert.equal(d.turns[0].response, 'a\n\nb\n\nc', '三段回复按序拼接')
})

test('⑤ 多轮日志仍按真实轮号排序，逐字不变', async () => {
  const d = await detailOf([
    { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
    u(2, 2, 1, '一'), a(3, 3, 1, 1, '答一'),
    { type: 'turn/end', seq: 4, time: 4, data: { turn: 1 } },
    { type: 'turn/start', seq: 5, time: 5, data: { turn: 2 } },
    u(6, 6, 2, '二'), a(7, 7, 2, 1, '答二'),
    { type: 'turn/end', seq: 8, time: 8, data: { turn: 2 } }
  ])
  assert.equal(d.turns.length, 2)
  assert.deepEqual(d.turns.map((t) => t.turn), [1, 2], '真实轮号原样保留')
  assert.equal(d.turns[1].prompts[0], '二')
})
