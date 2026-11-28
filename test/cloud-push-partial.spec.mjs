
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { createCloudLink } from '../lib/cloud-link.mjs'

const results = []
function ok(name, cond, extra) { results.push({ name, pass: !!cond, extra: extra || '' }) }

function makeLink(bodyJson) {
  const store = path.join(os.tmpdir(), 'dsh-spec-cloud-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.json')
  const link = createCloudLink({
    nodeId: 'ABCDEFGH12345678',
    storePath: store,
    base: 'http://127.0.0.1:1/api/cloud',
    fetch: () => Promise.resolve({
      status: 200,
      json: () => Promise.resolve(bodyJson)
    }),
    log: () => {}
  })
  return link
}

async function run() {

  const l1 = makeLink({ ok: false, sent: 5, failed: 1, code: '80100000', msg: 'partial', reason: '', error: '' })
  const r1 = await l1.pushNotify({ title: '「会话一」生成完成', sessionId: 's1', body: '点此查看结果' })
  ok('ok:false 但 sent=5 ⇒ 上层还能看到 sent=5', Number(r1.sent) === 5, JSON.stringify(r1))
  ok('failed 也透出（1 台没送达）', Number(r1.failed) === 1, JSON.stringify(r1))
  ok('ok 仍是 false（不谎报全成功）', r1.ok === false, String(r1.ok))

  const l2 = makeLink({ ok: false, sent: 0, failed: 0, reason: 'no-token', error: '没有可推送的真机 token' })
  const r2 = await l2.pushNotify({ title: 't', sessionId: 's2' })
  ok('sent=0 ⇒ 上层判「一台都没发出」（会回退本机）', Number(r2.sent || 0) === 0, JSON.stringify(r2))

  const l3 = makeLink({ ok: true, sent: 6, failed: 0, skipped: 1, category: 'WORK' })
  const r3 = await l3.pushNotify({ title: 't', sessionId: 's3' })
  ok('全成功 ⇒ ok:true sent=6', r3.ok === true && Number(r3.sent) === 6, JSON.stringify(r3))

  let pass = 0
  for (const r of results) {
    if (r.pass) pass += 1
    console.log((r.pass ? 'PASS ' : 'FAIL ') + r.name + (r.pass ? '' : '  << ' + r.extra))
  }
  console.log('\n' + pass + '/' + results.length + ' passed')
  if (pass !== results.length) process.exitCode = 1
}

run().catch((e) => { console.log('SPEC THREW: ' + ((e && e.stack) || e)); process.exitCode = 1 })
