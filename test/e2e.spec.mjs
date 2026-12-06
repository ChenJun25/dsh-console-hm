import assert from 'node:assert/strict'
import {
  E2E_VERSION, KEY_LEN, IV_LEN, TAG_LEN, X25519_LEN, CHUNK_BYTES, MAX_PLAIN_BYTES,
  lp, b64, unb64, unhex,
  genX25519, sharedSecret,
  hkdf32, pairSecret,
  aadOf, seal, open,
  pubTag, pubTagOk,
  sessionKey, keyId,
  wrap, unwrap, isEnvelope,
  isPlainPath,
  sealChunks, openChunks,
  selfTest
} from '../lib/e2e.mjs'

let n = 0
const ok = (t) => { n++; console.log('  ok - ' + t) }
const section = (t) => console.log('\n' + t)

section('lp 长度前缀编码')

{
  const a = lp('ab', 'c')

  assert.equal(a.length, 11)
  assert.equal(a.readUInt32BE(0), 2)
  assert.equal(a.readUInt32BE(6), 1)
  assert.equal(a.toString('utf8', 4, 6), 'ab')
  assert.equal(a.toString('utf8', 10, 11), 'c')
  ok('两段拼接，各自带 4 字节长度前缀')
}

{

  assert.notDeepEqual(lp('ab', 'c'), lp('a', 'bc'))
  ok('不同切分产出不同字节（防拼接歧义）')
}

{
  assert.equal(lp().length, 0)
  assert.equal(lp('').length, 4)
  assert.equal(lp('').readUInt32BE(0), 0)
  ok('空输入 / 空段')
}

{
  const buf = Buffer.from([0xff, 0x00])
  const out = lp(buf)
  assert.equal(out.readUInt32BE(0), 2)
  assert.deepEqual(out.subarray(4), buf)
  ok('接受 Buffer 与含 0x00 的二进制')
}

section('b64 / unb64 / unhex')

{
  const b = Buffer.from('hello')
  assert.equal(b64(b), 'aGVsbG8=')
  assert.deepEqual(unb64(b64(b)), b)
  ok('base64 往返')
}

{
  assert.equal(unb64(''), null)
  assert.equal(unb64(null), null)
  assert.equal(unb64(undefined), null)
  assert.equal(unb64(123), null)
  ok('非法输入返回 null 不抛')
}

{
  assert.deepEqual(unhex('deadbeef'), Buffer.from([0xde, 0xad, 0xbe, 0xef]))
  assert.equal(unhex('abc'), null)
  assert.equal(unhex('zz'), null)
  assert.equal(unhex(''), null)
  assert.equal(unhex(null), null)
  ok('unhex 只认偶数长度合法 hex')
}

section('genX25519 / sharedSecret')

{
  const k = genX25519()
  assert.ok(k)
  assert.equal(k.pub.length, X25519_LEN)
  assert.ok(k.priv.length > 0)
  ok('生成密钥对，公钥恰好 32 字节')
}

{
  const a = genX25519()
  const b = genX25519()
  const ssA = sharedSecret(a.priv, b.pub)
  const ssB = sharedSecret(b.priv, a.pub)
  assert.ok(ssA && ssB)
  assert.equal(ssA.length, X25519_LEN)
  assert.deepEqual(ssA, ssB)
  ok('共享秘密两侧一致')
}

{
  const a = genX25519()
  assert.equal(sharedSecret(a.priv, Buffer.alloc(31)), null)
  assert.equal(sharedSecret(a.priv, Buffer.alloc(32)), null)
  assert.equal(sharedSecret(Buffer.alloc(0), a.pub), null)
  assert.equal(sharedSecret(null, a.pub), null)
  ok('非法输入返回 null 不抛')
}

section('hkdf32 / pairSecret')

{
  const ikm = Buffer.from('input-key-material')
  const k1 = hkdf32(ikm, 'salt', 'info')
  const k2 = hkdf32(ikm, 'salt', 'info')
  assert.ok(k1)
  assert.equal(k1.length, KEY_LEN)
  assert.deepEqual(k1, k2)
  ok('同输入同输出，32 字节')
}

{
  const ikm = Buffer.from('x')
  assert.notDeepEqual(hkdf32(ikm, 'salt-a', 'info'), hkdf32(ikm, 'salt-b', 'info'))
  assert.notDeepEqual(hkdf32(ikm, 'salt', 'info-a'), hkdf32(ikm, 'salt', 'info-b'))
  ok('salt / info 任一不同则结果不同')
}

{
  assert.equal(hkdf32(Buffer.alloc(0), 's', 'i'), null)
  assert.equal(hkdf32(null, 's', 'i'), null)
  ok('空 ikm 返回 null')
}

{
  const p1 = pairSecret('123456', 'pt_' + '0'.repeat(32), 'node-1')
  const p2 = pairSecret('123456', 'pt_' + '0'.repeat(32), 'node-1')
  assert.ok(p1)
  assert.equal(p1.length, KEY_LEN)
  assert.deepEqual(p1, p2)
  ok('pairSecret 稳定')
}

{
  const t = 'pt_' + '0'.repeat(32)
  assert.notDeepEqual(pairSecret('111111', t, 'n'), pairSecret('222222', t, 'n'))
  assert.notDeepEqual(pairSecret('111111', t, 'n'), pairSecret('111111', t, 'm'))
  assert.notDeepEqual(pairSecret('111111', t, 'n'), pairSecret('111111', 'pt_' + '1'.repeat(32), 'n'))
  ok('码 / 票据 / nodeId 任一不同则 pairSecret 不同')
}

{
  assert.equal(pairSecret('', 'pt_x', 'n'), null)
  assert.equal(pairSecret('123456', '', 'n'), null)
  assert.equal(pairSecret(null, null, null), null)
  ok('缺码或缺票据返回 null')
}

section('aadOf / seal / open')

{
  const a1 = aadOf('POST', '/cmd', 'tok')
  const a2 = aadOf('post', '/cmd', 'tok')
  assert.deepEqual(a1, a2)
  assert.equal(a1.length, 32)
  ok('AAD 对 method 大小写不敏感，32 字节')
}

{
  assert.notDeepEqual(aadOf('POST', '/cmd', 'tok'), aadOf('POST', '/other', 'tok'))
  assert.notDeepEqual(aadOf('POST', '/cmd', 'tok'), aadOf('POST', '/cmd', 'tok2'))
  ok('AAD 随 path / token 变化')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('POST', '/cmd', 'tok')
  const plain = Buffer.from('{"op":"sessions"}')
  const box = seal(key, plain, aad)
  assert.ok(box)
  assert.equal(box.iv.length, IV_LEN)
  assert.equal(box.tag.length, TAG_LEN)
  const back = open(key, box, aad)
  assert.deepEqual(back, plain)
  ok('加解密往返')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('POST', '/cmd', 'tok')
  const box = seal(key, Buffer.from('x'), aad)
  const otherKey = Buffer.alloc(KEY_LEN, 8)
  assert.equal(open(otherKey, box, aad), null)
  ok('换密钥解不开')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('POST', '/cmd', 'tok')
  const box = seal(key, Buffer.from('x'), aad)
  assert.equal(open(key, box, aadOf('POST', '/other', 'tok')), null)
  ok('换 AAD（换路径）解不开')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('POST', '/cmd', 'tok')
  const box = seal(key, Buffer.from('hello'), aad)
  const bad = { iv: box.iv, ct: Buffer.from(box.ct).fill(0), tag: box.tag }
  assert.equal(open(key, bad, aad), null)
  ok('密文被篡改则认证失败')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('POST', '/cmd', 'tok')
  const box = seal(key, Buffer.from('hello'), aad)
  const bad = { iv: box.iv, ct: box.ct, tag: Buffer.from(box.tag).fill(0) }
  assert.equal(open(key, bad, aad), null)
  ok('tag 被篡改则认证失败')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('POST', '/cmd', 'tok')
  assert.equal(seal(Buffer.alloc(16), Buffer.from('x'), aad), null)
  assert.equal(seal(null, Buffer.from('x'), aad), null)
  assert.equal(seal(Buffer.alloc(KEY_LEN, 7), null, aad), null)
  assert.equal(seal(Buffer.alloc(KEY_LEN, 7), Buffer.alloc(MAX_PLAIN_BYTES + 1), aad), null)
  ok('非法密钥 / 空明文 / 超限明文返回 null')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('POST', '/cmd', 'tok')
  assert.equal(open(key, null, aad), null)
  assert.equal(open(key, { iv: Buffer.alloc(11), ct: Buffer.alloc(1), tag: Buffer.alloc(16) }, aad), null)
  assert.equal(open(key, { iv: Buffer.alloc(12), ct: Buffer.alloc(1), tag: Buffer.alloc(15) }, aad), null)
  ok('open 对畸形 box 返回 null')
}

{

  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('POST', '/cmd', 'tok')
  const b1 = seal(key, Buffer.from('same'), aad)
  const b2 = seal(key, Buffer.from('same'), aad)
  assert.notDeepEqual(b1.iv, b2.iv)
  assert.notDeepEqual(b1.ct, b2.ct)
  ok('每次加密 IV 不同（同一明文密文也不同）')
}

section('pubTag / pubTagOk')

{
  const ps = Buffer.alloc(KEY_LEN, 3)
  const pub = Buffer.alloc(X25519_LEN, 9)
  const tag = pubTag(ps, pub)
  assert.ok(tag)
  assert.equal(tag.length, 32)
  assert.equal(pubTagOk(ps, pub, tag), true)
  ok('标签自校验通过')
}

{
  const ps = Buffer.alloc(KEY_LEN, 3)
  const pubA = Buffer.alloc(X25519_LEN, 9)
  const pubB = Buffer.alloc(X25519_LEN, 10)
  const tag = pubTag(ps, pubA)
  assert.equal(pubTagOk(ps, pubB, tag), false)
  ok('换公钥则标签不匹配（中间人换不了公钥）')
}

{
  const psA = Buffer.alloc(KEY_LEN, 3)
  const psB = Buffer.alloc(KEY_LEN, 4)
  const pub = Buffer.alloc(X25519_LEN, 9)
  const tag = pubTag(psA, pub)
  assert.equal(pubTagOk(psB, pub, tag), false)
  ok('换 pairSecret 则标签不匹配')
}

{
  const ps = Buffer.alloc(KEY_LEN, 3)
  const pub = Buffer.alloc(X25519_LEN, 9)
  assert.equal(pubTagOk(ps, pub, Buffer.alloc(31)), false)
  assert.equal(pubTagOk(ps, pub, null), false)
  assert.equal(pubTagOk(Buffer.alloc(16), pub, Buffer.alloc(32)), false)
  ok('畸形输入一律 false，不抛')
}

section('sessionKey / keyId')

{
  const ss = Buffer.alloc(X25519_LEN, 5)
  const pa = Buffer.alloc(X25519_LEN, 1)
  const pb = Buffer.alloc(X25519_LEN, 2)
  const k1 = sessionKey(ss, pa, pb, 'node-1')
  const k2 = sessionKey(ss, pb, pa, 'node-1')
  assert.ok(k1 && k2)
  assert.deepEqual(k1, k2)
  ok('双方公钥顺序不影响结果（内部排序）')
}

{
  const ss = Buffer.alloc(X25519_LEN, 5)
  const pa = Buffer.alloc(X25519_LEN, 1)
  const pb = Buffer.alloc(X25519_LEN, 2)
  assert.notDeepEqual(sessionKey(ss, pa, pb, 'node-1'), sessionKey(ss, pa, pb, 'node-2'))
  ok('换 nodeId 则密钥不同')
}

{
  const ss = Buffer.alloc(X25519_LEN, 5)
  const pa = Buffer.alloc(X25519_LEN, 1)
  const pb = Buffer.alloc(X25519_LEN, 2)
  assert.notDeepEqual(sessionKey(ss, pa, pb, 'n'), sessionKey(ss, pa, Buffer.alloc(X25519_LEN, 3), 'n'))
  ok('换对方公钥则密钥不同（防跨设备重放）')
}

{
  assert.equal(sessionKey(Buffer.alloc(16), Buffer.alloc(32), Buffer.alloc(32), 'n'), null)
  assert.equal(sessionKey(null, Buffer.alloc(32), Buffer.alloc(32), 'n'), null)
  ok('畸形共享秘密返回 null')
}

{
  assert.equal(keyId(Buffer.alloc(KEY_LEN, 7)).length, 16)
  assert.equal(keyId(Buffer.alloc(16)), '')
  assert.equal(keyId(null), '')
  ok('keyId 是 16 位 hex，畸形输入回空串')
}

section('wrap / unwrap / isEnvelope')

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const env = wrap(key, 'POST', '/cmd', 'tok', '{"op":"x"}')
  assert.ok(env)
  assert.equal(env.e2e, 1)
  assert.equal(env.v, E2E_VERSION)
  assert.equal(env.kid, keyId(key))
  assert.ok(env.iv && env.ct && env.tag)
  ok('wrap 产出完整信封')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const env = wrap(key, 'POST', '/cmd', 'tok', '{"op":"x"}')
  const plain = unwrap(key, 'POST', '/cmd', 'tok', env)
  assert.ok(plain)
  assert.equal(plain.toString('utf8'), '{"op":"x"}')
  ok('wrap / unwrap 往返')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const env = wrap(key, 'POST', '/cmd', 'tok', '{"op":"x"}')
  assert.equal(unwrap(key, 'POST', '/other', 'tok', env), null)
  assert.equal(unwrap(key, 'POST', '/cmd', 'tok2', env), null)
  assert.equal(unwrap(key, 'GET', '/cmd', 'tok', env), null)
  ok('AAD 不匹配（换 method/path/token）一律解不开')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const env = wrap(key, 'POST', '/cmd', 'tok', 'x')
  assert.equal(unwrap(key, 'POST', '/cmd', 'tok', Object.assign({}, env, { v: 99 })), null)
  ok('版本号不认就拒')
}

{
  assert.equal(isEnvelope({ e2e: 1 }), true)
  assert.equal(isEnvelope({ e2e: 2 }), false)
  assert.equal(isEnvelope({}), false)
  assert.equal(isEnvelope(null), false)
  assert.equal(isEnvelope('x'), false)
  ok('isEnvelope 只认 e2e === 1')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const env = wrap(key, 'POST', '/cmd', 'tok', 'x')
  assert.equal(unwrap(key, 'POST', '/cmd', 'tok', Object.assign({}, env, { iv: 'bad' })), null)
  assert.equal(unwrap(key, 'POST', '/cmd', 'tok', Object.assign({}, env, { ct: '' })), null)
  ok('畸形信封字段返回 null')
}

section('isPlainPath')

{
  for (const p of ['/info', '/claim', '/pair/ticket', '/qr', '/newcode', '/pair/start', '/pair/poll', '/mp/api/ws', '/mp-cookie', '/gui/', '/gui/index.html', '/pet', '/web', '']) {
    assert.equal(isPlainPath(p), true, p + ' 应走明文')
  }
  ok('配对 / 状态 / mp / gui / pet / web 走明文')
}

{
  for (const p of ['/cmd', '/sessions', '/attachment', '/file', '/upload', '/session', '/newcodex', '/infox']) {
    assert.equal(isPlainPath(p), false, p + ' 应加密')
  }
  ok('业务接口一律加密（默认安全）')
}

{

  assert.equal(isPlainPath('/newcodex'), false)
  assert.equal(isPlainPath('/pairx'), false)
  ok('前缀匹配不越界')
}

section('sealChunks / openChunks')

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('GET', '/attachment', 'tok')
  const data = Buffer.from('hello world')
  const chunks = sealChunks(key, data, aad)
  assert.ok(chunks)
  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].seq, 0)
  const back = openChunks(key, chunks, aad)
  assert.deepEqual(back, data)
  ok('单块往返')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('GET', '/attachment', 'tok')
  const data = Buffer.alloc(CHUNK_BYTES * 2 + 1, 0x41)
  const chunks = sealChunks(key, data, aad)
  assert.equal(chunks.length, 3)
  assert.deepEqual(openChunks(key, chunks, aad), data)
  ok('三块往返（64KB × 2 + 1 字节）')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('GET', '/attachment', 'tok')
  const chunks = sealChunks(key, Buffer.from('abc'), aad)

  assert.equal(openChunks(key, [Object.assign({}, chunks[0], { seq: 5 })], aad), null)
  ok('块序号被改则拒')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('GET', '/attachment', 'tok')
  const chunks = sealChunks(key, Buffer.alloc(CHUNK_BYTES * 2, 0x42), aad)
  const tampered = chunks.map((c, i) => i === 1 ? Object.assign({}, c, { ct: Buffer.from(c.ct).fill(0) }) : c)
  assert.equal(openChunks(key, tampered, aad), null)
  ok('中间某块被篡改则整体失败（不返回半截）')
}

{
  const key = Buffer.alloc(KEY_LEN, 7)
  const aad = aadOf('GET', '/attachment', 'tok')
  const chunks = sealChunks(key, Buffer.from('x'), aad)
  assert.equal(openChunks(key, chunks, aadOf('GET', '/other', 'tok')), null)
  ok('换 AAD 则块解不开')
}

{
  assert.equal(sealChunks(null, Buffer.from('x'), Buffer.alloc(0)), null)
  assert.equal(sealChunks(Buffer.alloc(KEY_LEN, 7), null, Buffer.alloc(0)), null)
  assert.equal(openChunks(Buffer.alloc(KEY_LEN, 7), null, Buffer.alloc(0)), null)
  assert.equal(openChunks(Buffer.alloc(KEY_LEN, 7), [], Buffer.alloc(0)).length, 0)
  ok('畸形输入返回 null / 空')
}

{

  const chunks = sealChunks(Buffer.alloc(KEY_LEN, 7), Buffer.alloc(0), Buffer.alloc(0))
  assert.ok(Array.isArray(chunks))
  assert.equal(chunks.length, 0)
  ok('空数据产出 0 块')
}

section('selfTest')

{
  const r = selfTest()
  assert.equal(r.ok, true, 'selfTest 失败：' + JSON.stringify(r.steps))
  assert.ok(r.steps.length >= 8)
  ok('内建自检全过（' + r.steps.length + ' 步）')
}

console.log('\n✓ e2e 全部通过（' + n + ' 组）')
