
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  timingSafeEqual
} from 'node:crypto'

export const E2E_VERSION = 1

export const PAIR_SALT = 'dsh-e2e-pair-v1'
export const PAIR_INFO_PREFIX = 'dsh-e2e-pair|'

export const SESSION_SALT_PREFIX = 'dsh-e2e-session-v1|'

export const KEY_LEN = 32
export const IV_LEN = 12
export const TAG_LEN = 16

export const X25519_LEN = 32

export const MAX_PLAIN_BYTES = 32 * 1024 * 1024

export function lp(...parts) {
  const chunks = []
  for (const p of parts) {
    const b = Buffer.isBuffer(p) ? p : Buffer.from(p instanceof Uint8Array ? p : String(p), 'utf8')
    const len = Buffer.allocUnsafe(4)
    len.writeUInt32BE(b.length, 0)
    chunks.push(len, b)
  }
  return Buffer.concat(chunks)
}

export function b64(v) {
  const b = Buffer.isBuffer(v) ? v : Buffer.from(v instanceof Uint8Array ? v : String(v), 'utf8')
  return b.toString('base64')
}

export function unb64(v) {
  if (typeof v !== 'string' || v === '') return null
  try {
    const b = Buffer.from(v, 'base64')

    return b.length > 0 ? b : null
  } catch {
    return null
  }
}

export function unhex(v) {
  if (typeof v !== 'string' || v.length === 0 || v.length % 2 !== 0) return null
  if (!/^[0-9a-fA-F]+$/.test(v)) return null
  try {
    return Buffer.from(v, 'hex')
  } catch {
    return null
  }
}

export function genX25519() {
  try {
    const { publicKey, privateKey } = generateKeyPairSync('x25519')
    const pubDer = publicKey.export({ type: 'spki', format: 'der' })
    const privDer = privateKey.export({ type: 'pkcs8', format: 'der' })

    const pub = Buffer.from(pubDer.subarray(pubDer.length - X25519_LEN))
    if (pub.length !== X25519_LEN) return null
    return { pub, priv: Buffer.from(privDer) }
  } catch {
    return null
  }
}

function publicKeyFromRaw(rawPub) {
  try {
    const prefix = Buffer.from('302a300506032b656e032100', 'hex')
    return createPublicKey({ key: Buffer.concat([prefix, rawPub]), format: 'der', type: 'spki' })
  } catch {
    return null
  }
}

function privateKeyFromDer(privDer) {
  try {
    return createPrivateKey({ key: privDer, format: 'der', type: 'pkcs8' })
  } catch {
    return null
  }
}

export function sharedSecret(privDer, peerPubRaw) {
  if (!Buffer.isBuffer(privDer) || !Buffer.isBuffer(peerPubRaw)) return null
  if (peerPubRaw.length !== X25519_LEN) return null
  try {
    const priv = privateKeyFromDer(privDer)
    const pub = publicKeyFromRaw(peerPubRaw)
    if (!priv || !pub) return null
    const ss = diffieHellman({ privateKey: priv, publicKey: pub })
    return ss.length === X25519_LEN ? Buffer.from(ss) : null
  } catch {
    return null
  }
}

export function hkdf32(ikm, salt, info) {
  if (!Buffer.isBuffer(ikm) || ikm.length === 0) return null
  try {
    const saltB = Buffer.isBuffer(salt) ? salt : Buffer.from(String(salt), 'utf8')
    const infoB = Buffer.isBuffer(info) ? info : Buffer.from(String(info), 'utf8')
    const out = Buffer.from(hkdfSync('sha256', ikm, saltB, infoB, KEY_LEN))
    return out.length === KEY_LEN ? out : null
  } catch {
    return null
  }
}

export function pairSecret(code, ticket, nodeId) {
  const c = String(code == null ? '' : code).trim()
  const t = String(ticket == null ? '' : ticket).trim()
  const n = String(nodeId == null ? '' : nodeId).trim()
  if (c === '' || t === '') return null
  return hkdf32(lp(c, t), PAIR_SALT, PAIR_INFO_PREFIX + n)
}

export function aadOf(method, path, token) {
  return createHash('sha256')
    .update(lp(String(method || '').toUpperCase(), String(path || ''), String(token || '')))
    .digest()
}

export function seal(key, plain, aad) {
  if (!Buffer.isBuffer(key) || key.length !== KEY_LEN) return null
  if (!Buffer.isBuffer(plain)) return null
  if (plain.length > MAX_PLAIN_BYTES) return null
  const aadB = Buffer.isBuffer(aad) ? aad : Buffer.alloc(0)
  try {
    const iv = randomBytes(IV_LEN)
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LEN })
    if (aadB.length > 0) cipher.setAAD(aadB)
    const ct = Buffer.concat([cipher.update(plain), cipher.final()])
    const tag = cipher.getAuthTag()
    if (tag.length !== TAG_LEN) return null
    return { iv, ct, tag }
  } catch {
    return null
  }
}

export function open(key, box, aad) {
  if (!Buffer.isBuffer(key) || key.length !== KEY_LEN) return null
  if (!box || !Buffer.isBuffer(box.iv) || !Buffer.isBuffer(box.ct) || !Buffer.isBuffer(box.tag)) return null
  if (box.iv.length !== IV_LEN || box.tag.length !== TAG_LEN) return null
  const aadB = Buffer.isBuffer(aad) ? aad : Buffer.alloc(0)
  try {
    const d = createDecipheriv('aes-256-gcm', key, box.iv, { authTagLength: TAG_LEN })
    if (aadB.length > 0) d.setAAD(aadB)
    d.setAuthTag(box.tag)
    const plain = Buffer.concat([d.update(box.ct), d.final()])
    return plain
  } catch {
    return null
  }
}

export function pubTag(pairSecretB, pubRaw) {
  if (!Buffer.isBuffer(pairSecretB) || pairSecretB.length !== KEY_LEN) return null
  if (!Buffer.isBuffer(pubRaw) || pubRaw.length !== X25519_LEN) return null
  try {
    return createHmac('sha256', pairSecretB).update(lp('pub', pubRaw)).digest()
  } catch {
    return null
  }
}

export function pubTagOk(pairSecretB, pubRaw, tag) {
  const want = pubTag(pairSecretB, pubRaw)
  if (!want || !Buffer.isBuffer(tag) || tag.length !== want.length) return false
  try {
    return timingSafeEqual(want, tag)
  } catch {
    return false
  }
}

export function sessionKey(ss, myLongPub, peerLongPub, nodeId) {
  if (!Buffer.isBuffer(ss) || ss.length !== X25519_LEN) return null
  if (!Buffer.isBuffer(myLongPub) || !Buffer.isBuffer(peerLongPub)) return null
  if (myLongPub.length !== X25519_LEN || peerLongPub.length !== X25519_LEN) return null

  const a = Buffer.compare(myLongPub, peerLongPub) <= 0 ? myLongPub : peerLongPub
  const b = a === myLongPub ? peerLongPub : myLongPub
  return hkdf32(ss, Buffer.concat([a, b]), SESSION_SALT_PREFIX + String(nodeId || ''))
}

export function keyId(key) {
  if (!Buffer.isBuffer(key) || key.length !== KEY_LEN) return ''
  return createHash('sha256').update(key).digest('hex').slice(0, 16)
}

export function wrap(key, method, path, token, plain) {
  const plainB = Buffer.isBuffer(plain) ? plain : Buffer.from(String(plain == null ? '' : plain), 'utf8')
  const box = seal(key, plainB, aadOf(method, path, token))
  if (!box) return null
  return {
    e2e: 1,
    v: E2E_VERSION,
    kid: keyId(key),
    iv: b64(box.iv),
    ct: b64(box.ct),
    tag: b64(box.tag)
  }
}

export function isEnvelope(body) {
  return !!(body && typeof body === 'object' && body.e2e === 1)
}

export function unwrap(key, method, path, token, env) {
  if (!isEnvelope(env)) return null
  if (Number(env.v) !== E2E_VERSION) return null
  const iv = unb64(env.iv)
  const ct = unb64(env.ct)
  const tag = unb64(env.tag)
  if (!iv || !ct || !tag) return null
  if (iv.length !== IV_LEN || tag.length !== TAG_LEN) return null
  return open(key, { iv, ct, tag }, aadOf(method, path, token))
}

export function isPlainPath(path) {
  const p = String(path || '')
  if (p === '') return true
  if (p === '/info') return true
  if (p === '/claim') return true
  if (p === '/pair/ticket') return true
  if (p === '/qr') return true
  if (p === '/newcode') return true
  if (p.startsWith('/pair/')) return true
  if (p.startsWith('/mp/')) return true

  if (p === '/mp-cookie') return true
  if (p.startsWith('/gui')) return true
  if (p.startsWith('/pet')) return true
  if (p.startsWith('/web')) return true
  return false
}

export const CHUNK_BYTES = 64 * 1024

export function sealChunks(key, data, aad) {
  if (!Buffer.isBuffer(data) || !Buffer.isBuffer(key) || key.length !== KEY_LEN) return null
  const out = []
  const base = randomBytes(8)
  let seq = 0
  for (let off = 0; off < data.length; off += CHUNK_BYTES) {
    const slice = data.subarray(off, Math.min(off + CHUNK_BYTES, data.length))
    const iv = Buffer.concat([Buffer.from([(seq >>> 24) & 0xff, (seq >>> 16) & 0xff, (seq >>> 8) & 0xff, seq & 0xff]), base])
    try {
      const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LEN })
      const aadB = Buffer.concat([aad, Buffer.from([(seq >>> 24) & 0xff, (seq >>> 16) & 0xff, (seq >>> 8) & 0xff, seq & 0xff])])
      cipher.setAAD(aadB)
      const ct = Buffer.concat([cipher.update(slice), cipher.final()])
      out.push({ seq, iv, ct, tag: cipher.getAuthTag() })
    } catch {
      return null
    }
    seq++
  }
  return out
}

export function openChunks(key, chunks, aad) {
  if (!Array.isArray(chunks) || !Buffer.isBuffer(key) || key.length !== KEY_LEN) return null
  const parts = []
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]
    if (!c || c.seq !== i) return null
    const aadB = Buffer.concat([aad, Buffer.from([(i >>> 24) & 0xff, (i >>> 16) & 0xff, (i >>> 8) & 0xff, i & 0xff])])
    const plain = open(key, { iv: c.iv, ct: c.ct, tag: c.tag }, aadB)
    if (!plain) return null
    parts.push(plain)
  }
  return Buffer.concat(parts)
}

export function selfTest() {
  const steps = []
  const fail = (m) => { steps.push('FAIL ' + m); return { ok: false, steps } }

  const a = genX25519()
  const b = genX25519()
  if (!a || !b) return fail('genX25519')
  steps.push('ok genX25519')

  const ssA = sharedSecret(a.priv, b.pub)
  const ssB = sharedSecret(b.priv, a.pub)
  if (!ssA || !ssB || !ssA.equals(ssB)) return fail('sharedSecret 两侧不一致')
  steps.push('ok sharedSecret 对称')

  const kA = sessionKey(ssA, a.pub, b.pub, 'node-1')
  const kB = sessionKey(ssB, b.pub, a.pub, 'node-1')
  if (!kA || !kB || !kA.equals(kB)) return fail('sessionKey 两侧不一致')
  steps.push('ok sessionKey 对称')

  const aad = aadOf('POST', '/cmd', 'tok')
  const env = wrap(kA, 'POST', '/cmd', 'tok', '{"op":"sessions"}')
  if (!env) return fail('wrap')
  const plain = unwrap(kB, 'POST', '/cmd', 'tok', env)
  if (!plain || plain.toString('utf8') !== '{"op":"sessions"}') return fail('unwrap 往返失败')
  steps.push('ok wrap/unwrap 往返')

  if (unwrap(kB, 'POST', '/other', 'tok', env) !== null) return fail('AAD 未拦住换路径')
  steps.push('ok AAD 拦住换路径')

  const tampered = Object.assign({}, env, { ct: b64(Buffer.from(unb64(env.ct)).fill(0)) })
  if (unwrap(kB, 'POST', '/cmd', 'tok', tampered) !== null) return fail('篡改未被发现')
  steps.push('ok 篡改被发现')

  const ps = pairSecret('123456', 'pt_' + '0'.repeat(32), 'node-1')
  if (!ps) return fail('pairSecret')
  const tag = pubTag(ps, a.pub)
  if (!pubTagOk(ps, a.pub, tag)) return fail('pubTag 校验失败')
  if (pubTagOk(ps, b.pub, tag)) return fail('pubTag 未拦住换公钥')
  steps.push('ok pubTag 绑定公钥')

  const big = randomBytes(CHUNK_BYTES * 2 + 100)
  const chunks = sealChunks(kA, big, aad)
  if (!chunks || chunks.length !== 3) return fail('sealChunks 块数不对')
  const back = openChunks(kB, chunks, aad)
  if (!back || !back.equals(big)) return fail('openChunks 往返失败')
  steps.push('ok 分块往返（3 块）')

  return { ok: true, steps }
}
