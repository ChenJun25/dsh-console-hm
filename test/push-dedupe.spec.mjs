
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pushRegister, pushTokenList, dedupeTokensByDevice, PUSH_TOKEN_PATH } from '../lib/index.js'

const results = []
function ok(name, cond, extra) { results.push({ name, pass: !!cond, extra: extra || '' }) }

const list = [
  { token: 'A_old', deviceId: 'dev-1', updatedAt: 100 },
  { token: 'A_new', deviceId: 'dev-1', updatedAt: 300 },
  { token: 'A_mid', deviceId: 'dev-1', updatedAt: 200 },
  { token: 'B_1', deviceId: 'dev-2', updatedAt: 50 },
  { token: 'N_1', deviceId: '', updatedAt: 10 },
  { token: 'N_2', deviceId: '', updatedAt: 20 }
]
const kept = dedupeTokensByDevice(list)
const keptToks = kept.map((t) => t.token).sort()
ok('同设备只留最新一条', keptToks.join(',') === 'A_new,B_1,N_1,N_2', keptToks.join(','))
ok('折叠后条数 6 -> 4', kept.length === 4, String(kept.length))
ok('无 deviceId 的条目一条不丢', kept.filter((t) => !t.deviceId).length === 2)

let backup = null
let had = false
try {
  had = fs.existsSync(PUSH_TOKEN_PATH)
  if (had) backup = fs.readFileSync(PUSH_TOKEN_PATH, 'utf8')
} catch (e) { had = false }

try {
  fs.mkdirSync(path.dirname(PUSH_TOKEN_PATH), { recursive: true })
  fs.writeFileSync(PUSH_TOKEN_PATH, JSON.stringify({
    tokens: [
      { token: 'old1', deviceId: 'dev-X', deviceModel: 'SGT-AL10', updatedAt: 1 },
      { token: 'old2', deviceId: 'dev-X', deviceModel: 'SGT-AL10', updatedAt: 2 },
      { token: 'other', deviceId: 'dev-Y', deviceModel: 'SGT-AL10', updatedAt: 3 },
      { token: 'nodev', deviceId: '', deviceModel: 'emulator', updatedAt: 4 }
    ]
  }, null, 2))

  const r = pushRegister({ pushToken: 'brandnew', deviceId: 'dev-X', deviceModel: 'SGT-AL10' })
  ok('pushRegister 返回 ok', r && r.ok === true)
  const after = pushTokenList().tokens
  const tails = after.map((t) => t.tokenTail).sort()
  ok('同设备旧 token 被剔除', !tails.includes('old1') && !tails.includes('old2'), tails.join(','))
  ok('新 token 已入账', tails.includes('brandnew'), tails.join(','))
  ok('别的设备不受影响', tails.includes('other'))
  ok('无 deviceId 的条目保留', tails.includes('nodev'))
} finally {
  try {
    if (had && backup != null) fs.writeFileSync(PUSH_TOKEN_PATH, backup)
    else if (!had) fs.unlinkSync(PUSH_TOKEN_PATH)
  } catch (e) {                           }
}

let bad = 0
for (const r of results) {
  if (!r.pass) bad += 1
  console.log((r.pass ? 'PASS  ' : 'FAIL  ') + r.name + (r.extra ? '  [' + r.extra + ']' : ''))
}
console.log('\n' + (results.length - bad) + '/' + results.length + ' passed')
process.exit(bad ? 1 : 0)
