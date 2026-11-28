
import http from 'node:http'
import crypto from 'node:crypto'
import { sendPush, isBadToken } from '../lib/hw-push.mjs'

const results = []
function ok(name, cond, extra) { results.push({ name, pass: !!cond, extra: extra || '' }) }

const BAD = 'BADTOKEN1234567890ABCDEF'

function startFake() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let buf = ''
      req.on('data', (d) => { buf += d })
      req.on('end', () => {
        let body = {}
        try { body = JSON.parse(buf) } catch (e) { body = {} }
        const toks = (body.target && body.target.token) || []
        const bad = toks.filter((t) => t === BAD)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        if (bad.length > 0) {
          res.end(JSON.stringify({
            code: '80100000',
            msg: JSON.stringify({
              failure: bad.length,
              illegalTokens: { tokenFormatError: bad },
              success: toks.length - bad.length
            })
          }))
        } else {
          res.end(JSON.stringify({ code: '80000000', msg: 'Success' }))
        }
      })
    })
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }))
  })
}

function fakeSa() {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  return {
    keyId: 'k1',
    subAccount: 'sub',
    projectId: 'p1',
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' })
  }
}

async function run() {
  const { srv, port } = await startFake()
  const sa = fakeSa()
  const logs = []
  const opt = {
    tokens: ['AAA111', 'BBB222', BAD],
    title: '「会话一」生成完成',
    body: '点此查看结果',
    sa,
    apiBase: 'http://127.0.0.1:' + port,
    log: (m) => logs.push(m)
  }

  const r1 = await sendPush(opt)
  ok('部分成功（80100000 且 success=2）⇒ ok:true，不再整批判失败', r1.ok === true, JSON.stringify(r1))
  ok('sent 取华为回报的真实送达台数', Number(r1.sent) === 2, String(r1.sent))
  ok('failed 取真实未送达台数', Number(r1.failed) === 1, String(r1.failed))
  ok('partial 标记为 true', r1.partial === true, String(r1.partial))
  ok('坏 token 被记下（isBadToken）', isBadToken(BAD) === true, String(isBadToken(BAD)))
  ok('日志有「部分成功」一行', logs.some((m) => m.indexOf('部分成功') >= 0), logs.join(' | '))

  const r2 = await sendPush(opt)
  ok('第二次发送不再带坏 token', Number(r2.sent) === 2 && r2.partial !== true, JSON.stringify(r2))
  ok('第二次发送报出剔除了几条', Number(r2.badSkipped) === 1, String(r2.badSkipped))

  const r3 = await sendPush(Object.assign({}, opt, { tokens: [BAD] }))
  ok('只剩坏 token ⇒ ok:false 且 reason=all-bad', r3.ok === false && r3.reason === 'all-bad', JSON.stringify(r3))

  const srv2 = await new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      let b = ''
      req.on('data', (d) => { b += d })
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: '80100000', msg: JSON.stringify({ failure: 2, success: 0 }) }))
      })
    })
    s.listen(0, '127.0.0.1', () => resolve({ s, port: s.address().port }))
  })
  const r4 = await sendPush(Object.assign({}, opt, { tokens: ['X1', 'X2'], apiBase: 'http://127.0.0.1:' + srv2.port }))
  ok('success=0 的 2xx ⇒ ok:false（不许误报成功）', r4.ok === false, JSON.stringify(r4))

  srv2.s.close()

  const srv3 = await new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      req.on('data', () => {})
      req.on('end', () => {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: '500', msg: 'boom' }))
      })
    })
    s.listen(0, '127.0.0.1', () => resolve({ s, port: s.address().port }))
  })
  const r5 = await sendPush(Object.assign({}, opt, { tokens: ['Y1'], apiBase: 'http://127.0.0.1:' + srv3.port }))
  ok('HTTP 500 ⇒ ok:false', r5.ok === false, JSON.stringify(r5))
  srv3.s.close()

  srv.close()

  let pass = 0
  for (const r of results) {
    if (r.pass) pass += 1
    console.log((r.pass ? 'PASS ' : 'FAIL ') + r.name + (r.pass ? '' : '  << ' + r.extra))
  }
  console.log('\n' + pass + '/' + results.length + ' passed')
  if (pass !== results.length) process.exitCode = 1
}

run().catch((e) => { console.log('SPEC THREW: ' + ((e && e.stack) || e)); process.exitCode = 1 })
