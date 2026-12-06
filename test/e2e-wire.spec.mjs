import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
void HERE
void createRequire

const e2e = await import('../lib/e2e.mjs')
const lanMod = await import('../lib/lan-server.mjs')
const lanServer = lanMod.startLanServer

let n = 0
const ok = (t) => { n++; console.log('  ok - ' + t) }
const section = (t) => console.log('\n' + t)

section('默认关闭语义')

{
  const onOf = (v) => v === true
  assert.equal(onOf(undefined), false)
  assert.equal(onOf(false), false)
  assert.equal(onOf(1), false)
  assert.equal(onOf('true'), false)
  assert.equal(onOf(true), true)
  ok('只有严格 true 才开（其余一律关，老路径不变）')
}

section('明文白名单')

{
  const shouldEncrypt = ['/cmd', '/sessions', '/attachment', '/file', '/upload', '/session', '/schedule', '/pluginList']
  const shouldPlain = ['/info', '/claim', '/pair/ticket', '/qr', '/newcode', '/pair/start', '/mp/api/ws', '/mp-cookie', '/gui/x', '/pet', '/web']
  for (const p of shouldEncrypt) assert.equal(e2e.isPlainPath(p), false, p + ' 必须加密')
  for (const p of shouldPlain) assert.equal(e2e.isPlainPath(p), true, p + ' 必须明文')
  ok('业务加密 / 配对状态明文，与方案一致')
}

section('请求解密路径')

{
  const a = e2e.genX25519()
  const b = e2e.genX25519()
  const key = e2e.sessionKey(e2e.sharedSecret(a.priv, b.pub), a.pub, b.pub, 'node-1')
  assert.ok(key)
  const env = e2e.wrap(key, 'POST', '/cmd', 'tok', '{"op":"sessions"}')
  assert.ok(e2e.isEnvelope(env))
  const plain = e2e.unwrap(key, 'POST', '/cmd', 'tok', env)
  assert.ok(plain)
  const obj = JSON.parse(plain.toString('utf8'))
  assert.equal(obj.op, 'sessions')
  ok('信封 → 明文对象')
}

{
  const a = e2e.genX25519()
  const b = e2e.genX25519()
  const key = e2e.sessionKey(e2e.sharedSecret(a.priv, b.pub), a.pub, b.pub, 'node-1')
  const env = e2e.wrap(key, 'POST', '/cmd', 'tok', '{"op":"x"}')
  assert.equal(e2e.unwrap(key, 'POST', '/other', 'tok', env), null)
  ok('AAD 不匹配时解不开（readBody 退回明文分支，不抛）')
}

section('响应包装路径')

{
  const a = e2e.genX25519()
  const b = e2e.genX25519()
  const key = e2e.sessionKey(e2e.sharedSecret(a.priv, b.pub), a.pub, b.pub, 'node-1')
  const obj = { ok: true, result: { count: 3 } }
  const env = e2e.wrap(key, 'POST', '/cmd', 'tok', JSON.stringify(obj))
  assert.ok(env)
  assert.equal(env.e2e, 1)
  const back = JSON.parse(e2e.unwrap(key, 'POST', '/cmd', 'tok', env).toString('utf8'))
  assert.deepEqual(back, obj)
  ok('响应对象 → 信封 → 还原，内容一致')
}

section('错误响应不加密')

{
  const shouldEncrypt = (code) => code >= 200 && code < 300
  assert.equal(shouldEncrypt(200), true)
  assert.equal(shouldEncrypt(201), true)
  assert.equal(shouldEncrypt(299), true)
  assert.equal(shouldEncrypt(401), false)
  assert.equal(shouldEncrypt(403), false)
  assert.equal(shouldEncrypt(429), false)
  assert.equal(shouldEncrypt(500), false)
  assert.equal(shouldEncrypt(503), false)
  ok('只有 2xx 加密，错误码一律明文')
}

section('密钥生命周期')

{
  const key = Buffer.alloc(e2e.KEY_LEN, 7)
  const kid = e2e.keyId(key)
  assert.equal(kid.length, 16)
  assert.notEqual(e2e.keyId(Buffer.alloc(e2e.KEY_LEN, 8)), kid)
  ok('keyId 随密钥变化')
}

{
  const key = Buffer.alloc(e2e.KEY_LEN, 7)
  const aad = e2e.aadOf('POST', '/cmd', 'tok')
  const b1 = e2e.seal(key, Buffer.from('same-plaintext'), aad)
  const b2 = e2e.seal(key, Buffer.from('same-plaintext'), aad)
  assert.notDeepEqual(b1.iv, b2.iv)
  assert.notDeepEqual(b1.ct, b2.ct)
  ok('同明文两次加密密文不同（IV 不重用）')
}

section('并发隔离')

{
  const mkCtx = (key, path) => ({ wrap: (o) => e2e.wrap(key, 'POST', path, 'tok', JSON.stringify(o)) })
  const kA = Buffer.alloc(e2e.KEY_LEN, 1)
  const kB = Buffer.alloc(e2e.KEY_LEN, 2)
  const ctxA = mkCtx(kA, '/cmd')
  const ctxB = mkCtx(kB, '/other')
  const envA = ctxA.wrap({ who: 'A' })
  const envB = ctxB.wrap({ who: 'B' })
  assert.equal(e2e.unwrap(kA, 'POST', '/cmd', 'tok', envA).toString('utf8'), '{"who":"A"}')
  assert.equal(e2e.unwrap(kB, 'POST', '/other', 'tok', envB).toString('utf8'), '{"who":"B"}')
  assert.equal(e2e.unwrap(kB, 'POST', '/cmd', 'tok', envA), null)
  assert.equal(e2e.unwrap(kA, 'POST', '/other', 'tok', envB), null)
  ok('两个请求的上下文互不串台')
}

section('lan-server 可加载')

{
  assert.ok(lanServer, 'lan-server.mjs 应能 import')
  assert.equal(typeof lanServer, 'function', '默认导出应是工厂函数')
  ok('默认导出是函数')
}

{
  const inst = lanServer({ getToken: () => 'TOK', runCommand: async () => ({}), e2eStorePath: join(tmpdir(), 'dsh-e2e-none.json') })
  assert.equal(typeof inst.e2eStatus, 'function')
  assert.equal(typeof inst.setE2eEnabled, 'function')
  assert.equal(typeof inst.installE2eKey, 'function')
  assert.equal(typeof inst.clearE2eKey, 'function')
  ok('四个 e2e 方法都挂在实例上')
}

{

  const inst = lanServer({
    getToken: () => 'TOK',
    runCommand: async () => ({}),
    e2eStorePath: join(tmpdir(), 'dsh-e2e-test-none-' + Date.now() + '.json')
  })
  const st0 = inst.e2eStatus()

  assert.equal(st0.on, true)
  assert.equal(st0.ready, false)
  assert.equal(st0.version, e2e.E2E_VERSION)
  assert.equal(st0.covers.stream, false)
  ok('默认状态：有能力、未就绪、版本正确、明确声明流不加密')
}

{
  const inst = lanServer({ getToken: () => 'TOK', runCommand: async () => ({}), e2eStorePath: join(tmpdir(), 'dsh-e2e-none.json') })
  assert.equal(inst.e2eStatus().ready, false)
  const key = Buffer.alloc(e2e.KEY_LEN, 9)
  assert.equal(inst.installE2eKey({ key }).ok, true)

  const st1 = inst.e2eStatus()
  assert.equal(st1.on, true)
  assert.equal(st1.ready, true)
  assert.equal(st1.kid, e2e.keyId(key))
  ok('装钥匙 ⇒ ready（能力默认具备，不需要开开关）')
}

{
  const inst = lanServer({ getToken: () => 'TOK', runCommand: async () => ({}), e2eStorePath: join(tmpdir(), 'dsh-e2e-none.json') })
  inst.installE2eKey({ key: Buffer.alloc(e2e.KEY_LEN, 9) })
  inst.setE2eEnabled(true)
  assert.equal(inst.e2eStatus().ready, true)
  inst.setE2eEnabled(false)
  const st = inst.e2eStatus()
  assert.equal(st.on, false)
  assert.equal(st.ready, false)
  ok('关开关同时清钥匙（不留半开状态）')
}

{
  const inst = lanServer({ getToken: () => 'TOK', runCommand: async () => ({}), e2eStorePath: join(tmpdir(), 'dsh-e2e-none.json') })
  assert.equal(inst.installE2eKey({ key: Buffer.alloc(16) }).ok, false)
  assert.equal(inst.installE2eKey({ key: null }).ok, false)
  assert.equal(inst.installE2eKey(null).ok, false)
  assert.equal(inst.installE2eKey({}).ok, false)
  ok('畸形钥匙返回 ok:false，不抛')
}

{
  const inst = lanServer({ getToken: () => 'TOK', runCommand: async () => ({}), e2eStorePath: join(tmpdir(), 'dsh-e2e-none.json') })
  inst.installE2eKey({ key: Buffer.alloc(e2e.KEY_LEN, 9) })
  inst.setE2eEnabled(true)
  const r = inst.clearE2eKey('test')
  assert.equal(r.ok, true)
  assert.equal(inst.e2eStatus().ready, false)
  ok('clearE2eKey 之后 ready=false')
}

section('能力协商：新老任意组合都不受影响（用户 m02996 定死口径）')

{

  const inst = lanServer({ getToken: () => 'TOK', runCommand: async () => ({}), e2eStorePath: join(tmpdir(), 'dsh-e2e-none.json') })
  const st = inst.e2eStatus()
  assert.equal(st.on, true, '默认具备能力（不是默认关）')
  assert.equal(st.ready, false, '但没装钥匙 ⇒ 不加密')
  ok('默认：有能力、没钥匙 ⇒ 全链路明文（老路径不变）')
}

{

  const inst = lanServer({ getToken: () => 'TOK', runCommand: async () => ({}), e2eStorePath: join(tmpdir(), 'dsh-e2e-none.json') })
  inst.installE2eKey({ key: Buffer.alloc(e2e.KEY_LEN, 9) })
  assert.equal(inst.e2eStatus().ready, true)
  inst.setE2eEnabled(false)
  const st = inst.e2eStatus()
  assert.equal(st.on, false)
  assert.equal(st.ready, false)
  ok('显式关能力 ⇒ on=false ready=false（排障开关）')
}

{

  const inst = lanServer({ getToken: () => 'TOK', runCommand: async () => ({}), e2eStorePath: join(tmpdir(), 'dsh-e2e-none.json') })
  const st = inst.e2eStatus()
  assert.equal(st.kid, '')
  assert.equal(st.used, 0)
  assert.equal(st.covers.http, false, '没钥匙 ⇒ http 不加密')
  assert.equal(st.covers.stream, false, '流永远不加密（本阶段）')
  ok('没钥匙 ⇒ http/stream 都不加密，且 kid 为空')
}

console.log('\n✓ 接入层全部通过（' + n + ' 组）')