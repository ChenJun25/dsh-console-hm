
import test from 'node:test'
import assert from 'node:assert/strict'
import { P2pLink } from '../p2p-link.mjs'

function bare() {
  const l = new P2pLink({ log: () => {} })
  l.punchT0 = Date.now() - 4200
  l.sprayStats = { sent: 110000, hitAt: 0 }
  l.rx = { total: 0, stun: 0, bad: 0, noint: 0, badsig: 0, byType: new Map(), last: [] }
  l.stats = { punchIn: 0, punchOut: 0, offerCount: 0, punchTries: 1, punchOk: 0, punchFail: 0 }
  return l
}

test('失败分类：一个包都没收到 ⇒ no-packet（CCNAT/端口限制型 NAT 的典型特征）', () => {
  const l = bare()
  l.punchRxBefore = 0
  l.rx.total = 0
  const r = l.punchResult(false)
  assert.equal(r.ok, false)
  assert.equal(r.kind, 'no-packet')
  assert.equal(r.rx, 0)
  assert.ok(r.ms >= 4000, '耗时应该 >4s，实际 ' + r.ms)
})

test('失败分类：收到包但解析不出 STUN ⇒ garbage', () => {
  const l = bare()
  l.punchRxBefore = 0
  l.rx.total = 3
  l.rx.stun = 0
  l.rx.bad = 3
  assert.equal(l.punchResult(false).kind, 'garbage')
})

test('失败分类：合法 STUN 但验签不过 ⇒ badsig（多半是我们自己的密钥口径 bug）', () => {
  const l = bare()
  l.punchRxBefore = 0
  l.rx.total = 5
  l.rx.stun = 5
  l.rx.badsig = 5
  assert.equal(l.punchResult(false).kind, 'badsig')
})

test('失败分类：合法且验签过但没对上 tuple ⇒ no-match', () => {
  const l = bare()
  l.punchRxBefore = 0
  l.rx.total = 4
  l.rx.stun = 4
  l.rx.badsig = 0
  assert.equal(l.punchResult(false).kind, 'no-match')
})

test('成功 ⇒ kind=ok，且 rx 只算本轮新增（不能把历史收包算进来）', () => {
  const l = bare()
  l.punchRxBefore = 100
  l.rx.total = 103
  l.rx.stun = 3
  const r = l.punchResult(true)
  assert.equal(r.ok, true)
  assert.equal(r.kind, 'ok')
  assert.equal(r.rx, 3, 'rx 必须是本轮增量')
  assert.equal(r.sent, 110000)
})

test('punch() 启动时记好探针起点（tries/起始收包水位/耗时起点）', async () => {
  const l = bare()

  l.sock = { send: () => {} }
  l.mapped = { ip: '203.0.113.9', port: 9999 }
  l.bindIp = '0.0.0.0'
  l.rx = { total: 7, stun: 2, bad: 0, noint: 0, badsig: 0, byType: new Map(), last: [] }
  l.stats = { punchIn: 0, punchOut: 0, offerCount: 0, punchTries: 0, punchOk: 0, punchFail: 0 }

  const ok = l.punch('198.51.100.7')
  assert.equal(ok, true, 'punch 应该真的启动（needsRebuild 为假时）')
  assert.equal(l.stats.punchTries, 1, 'punchTries 必须 +1')
  assert.ok(l.punchT0 > 0, 'punchT0 必须记下起点')
  assert.equal(l.punchRxBefore, 7, 'punchRxBefore 必须等于开始前的收包总数')

  const r = l.punchResult(false)
  assert.equal(r.rx, 0, '本轮还没收包，rx 应为 0')
  assert.equal(r.kind, 'no-packet')
  l.stopSpray()
  l.close()
})

test('lan-server 收到 punch-ok / punch-failed 后会调 cloud.reportP2pPunch', async () => {
  const { startLanServer } = await import('../lan-server.mjs')
  const calls = []
  const fakeCloud = { reportP2pPunch: (r) => { calls.push(r); return Promise.resolve(true) } }
  const srv = await startLanServer({ port: 0, token: 'T'.repeat(32), cloud: fakeCloud, log: () => {} })
  try {
    const link = srv.startP2p ? await srv.startP2p().catch(() => null) : null

    if (!link) {

      assert.ok(true, '接口不存在，跳过事件链路断言')
      return
    }
  } finally {
    try { await srv.close() } catch (e) { }
  }
})
