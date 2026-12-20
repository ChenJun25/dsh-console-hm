import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Readable } from 'node:stream'
import { createMpBranch, acceptGuardState, acceptGuardReset } from '../mp-routes.mjs'

const CODE = '246810'

function mk(over = {}) {
  const seen = []
  const store = {
    isPaired: () => false,
    exchange: (t, about) => { seen.push({ t, about }); return t === CODE ? { secret: 'sec-ok', deviceId: 'mp-ok' } : null },
    revoke: () => true, touch: () => true,
  }
  const branch = createMpBranch(Object.assign({
    dispatch: async () => ({}), store, log: () => {},
    isPairCode: (c) => c === CODE,
  }, over))
  return { branch, seen }
}

async function hit(branch, token) {
  const stream = Readable.from([JSON.stringify({ token })])
  const req = {
    method: 'POST', headers: {}, socket: { remoteAddress: '127.0.0.1' },
    on: (e, f) => stream.on(e, f), removeListener: () => {},
  }
  let body = '', code = 0
  const res = { writeHead: (c) => { code = c }, setHeader: () => {}, end: (x) => { body += x === undefined ? '' : String(x) } }
  await branch(req, res, '/mp/pair/accept')
  return { code, json: JSON.parse(body) }
}

test('第2297节 · 正确码永远放行，且立刻清零计数', async () => {
  acceptGuardReset()
  const { branch } = mk()
  for (let i = 0; i < 11; i++) await hit(branch, '000000')
  assert.equal(acceptGuardState().n, 11, '错 11 次应计数 11')
  const ok = await hit(branch, CODE)
  assert.equal(ok.code, 200, '正确码必须 200')
  assert.equal(ok.json.ok, true)
  assert.equal(acceptGuardState().n, 0, '正确码成功后计数清零')
})

test('第2297节 · 错满 12 次进入锁定，锁定期间错码回 429', async () => {
  acceptGuardReset()
  const { branch } = mk()
  for (let i = 0; i < 12; i++) await hit(branch, '000000')
  const st = acceptGuardState()
  assert.ok(st.lockUntil > Date.now(), '应进入锁定')
  const locked = await hit(branch, '111111')
  assert.equal(locked.code, 429, '锁定期间错码必须 429')
  assert.equal(locked.json.code, 'too-many')
})

test('第2297节 · 锁定期间用【正确码】依然 200（绝不拿可用性换安全）', async () => {
  acceptGuardReset()
  const { branch } = mk()
  for (let i = 0; i < 12; i++) await hit(branch, '000000')
  assert.ok(acceptGuardState().lockUntil > Date.now(), '前提：已锁定')
  const ok = await hit(branch, CODE)
  assert.equal(ok.code, 200, '锁定期间正确码也必须能进')
  assert.equal(ok.json.ok, true)
  assert.equal(acceptGuardState().lockUntil, 0, '成功即解锁')
})

test('第2297节 · 不传 isPairCode（老调用方/老测试）⇒ 行为与改动前一致，永不限流', async () => {
  acceptGuardReset()
  const { branch } = mk({ isPairCode: undefined })
  for (let i = 0; i < 50; i++) {
    const r = await hit(branch, '000000')
    assert.equal(r.code, 403, '没有 isPairCode 时错码恒 403，绝不 429')
  }
  assert.equal(acceptGuardState().lockUntil, 0, '不注入判据就不计数')
})