import os from 'node:os'
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { Transform, Readable } from 'node:stream'
import zlib from 'node:zlib'
import dgram from 'node:dgram'
import { spawn } from 'node:child_process'

import { cookieValue } from './mp-contract.mjs'
import { hostStats } from './host-stats.mjs'

import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join, basename, isAbsolute, resolve as resolvePath } from 'node:path'

import { mimeOfName } from './attachments.mjs'

import { iconsPayload } from './icons.mjs'
import { WAN_DEFAULT_LIMIT_BPS } from './wan-meter.mjs'

import { aboutOf } from './mp-routes.mjs'

import { P2pLink } from './p2p-link.mjs'

import { startHls, startFlv, streamMode, flvCurrent, stopHls, readM3u8, readSegment, hlsBusy, screenAvailable, ensureScreenReady, screenFfmpegReady, clearHlsDir, screenDiag, diagText, listDisplays, resolveDisplay, activeDisplay, activeGeometry, activeProfile } from './screen-stream.mjs'
import { streamProfileNow, streamSettingsView } from './stream-settings.mjs'

function captureMatchesProfile(act, want) {
  return !!act && !!want && act.fps === want.fps && act.bitrate === want.bitrate && act.width === want.width
}
import { frpcReady } from './frpc-bootstrap.mjs'

import { ffmpegAutoState, ffmpegErrorText } from './ffmpeg-bootstrap.mjs'

import { controlAllowed, screenControlInfo, setControlAllowed, inputMove, inputClick, inputWheel } from './screen-input.mjs'

import {
  E2E_VERSION as E2E_VER,
  KEY_LEN as E2E_KEY_LEN,
  isEnvelope as e2eIsEnvelope,
  isPlainPath as e2eIsPlainPath,
  unwrap as e2eUnwrap,
  wrap as e2eWrap,
  aadOf as e2eAadOf,
  keyId as e2eKeyId,
  genX25519 as e2eGenKey,
  sharedSecret as e2eShared,
  sessionKey as e2eSessionKey,
  pairSecret as e2ePairSecret,
  pubTag as e2ePubTag,
  pubTagOk as e2ePubTagOk,
  sealChunks as e2eSealChunks,
  openChunks as e2eOpenChunks,
  b64 as e2eB64,
  unb64 as e2eUnb64
} from './e2e.mjs'

const boundPortRef = { value: 0 }

const PAIR_TTL = 15 * 60 * 1000

const PHONE_TTL = 2 * 60 * 1000

const LOCAL_LINK_TTL = PHONE_TTL

const DEVICE_ONLINE_TTL = 10 * 60 * 1000
const MAX_TRIES = 20

const DISCOVERY_MAGIC = 'DSH-CONSOLE-PROBE'
const DISCOVERY_PORT = 8899

const PUB_BLOCKED = new Set(['/', '/pair', '/qr', '/newcode', '/claim', '/pair/ticket', '/web', '/pet'])

const INTERNAL_HEADER = 'x-dsh-console-internal'

const HOST_ROOT_PATHS = ['/mcp-connector', '/__bili', '/api/dsh-skills-manager', '/uf', '/univer-api', '/univer-viewer', '/wxbridge', '/dsh-market', '/dsh-memes-api', '/dsh-memes-export', '/dsh-whale', '/gate', '/memes-panel', '/modsearch', '/bili', '/plugins']
function isHostRootPath(p) {
  for (const b of HOST_ROOT_PATHS) { if (p === b || p.startsWith(b + '/')) return true }
  return false
}

function hasDshAuthCookie(req) {
  const raw = String((req && req.headers && req.headers.cookie) || '')
  if (raw === '') return false
  return /(^|;\s*)dsh-auth-[A-Za-z0-9_-]+=/.test(raw)
}

const DSH_AUTH_COOKIE_RE = /^dsh-auth-[A-Za-z0-9_-]+=/
function stripDshAuthCookies(raw) {
  const out = []
  for (const one of String(raw || '').split(';')) {
    const s = one.trim()
    if (s === '') continue
    if (DSH_AUTH_COOKIE_RE.test(s)) continue
    out.push(s)
  }
  return out.join('; ')
}
function dshAuthCookiesOf(raw) {
  const out = []
  const list = Array.isArray(raw) ? raw : (raw ? [raw] : [])
  for (const line of list) {
    const m = String(line).match(/^(dsh-auth-[A-Za-z0-9_-]+=[^;,\s]+)/)
    if (m) out.push(m[1])
  }
  return out
}

function safePipe(src, res) {
  let done = false
  const cleanup = () => {
    if (done) return
    done = true
    try { src.unpipe(res) } catch (e) { }
    try { src.destroy() } catch (e) { }
  }
  try { res.once('close', cleanup) } catch (e) { }
  try { res.once('finish', cleanup) } catch (e) { }
  try {
    src.once('end', () => {
      try { res.removeListener('close', cleanup) } catch (e) { }
      try { res.removeListener('finish', cleanup) } catch (e) { }
    })
  } catch (e) { }
  try {
    src.pipe(res)
  } catch (e) {
    try { res.destroy() } catch (x) { }
  }
}

function failOrDestroy(res, code, obj) {
  try {
    if (res.headersSent || res.writableEnded) { res.destroy(); return }
  } catch (e) { }
  try { sendJson(res, code, obj) } catch (e) { try { res.destroy() } catch (x) { } }
}

export const guiPrefixBootstrap = "(function(){\n  if(window.__DSH_CONSOLE_GUI_PREFIX__)return;\n  var match=location.pathname.match(/^((?:\\/(?:dsh-console|dafeiyu|dsh-dafeiyu-panel)(?:\\/[A-Z0-9]{15})?)?\\/gui)(?:\\/|$)/);\n  if(!match)return;\n  var prefix=match[1];\n  window.__DSH_CONSOLE_GUI_PREFIX__=prefix;\n  function rewrite(value){\n    if(typeof value!==\"string\"||value===\"\")return value;\n    try{\n      if(value.charAt(0)===\"/\"){\n        if(value.charAt(1)===\"/\"||value===prefix||value.indexOf(prefix+\"/\")===0)return value;\n        return prefix+value;\n      }\n      if(/^(?:https?|wss?):\\/\\//i.test(value)){\n        var u=new URL(value);\n        var same=u.host===location.host&&((u.protocol===\"http:\"||u.protocol===\"https:\")?u.protocol===location.protocol:(location.protocol===\"https:\"?u.protocol===\"wss:\":u.protocol===\"ws:\"));\n        if(!same||u.pathname===prefix||u.pathname.indexOf(prefix+\"/\")===0)return value;\n        u.pathname=prefix+u.pathname;\n        return u.href;\n      }\n    }catch(e){}\n    return value;\n  }\n  if(window.fetch){\n    var nativeFetch=window.fetch;\n    window.fetch=function(input,init){\n      try{\n        if(typeof input===\"string\")input=rewrite(input);\n        else if(typeof URL!==\"undefined\"&&input instanceof URL)input=new URL(rewrite(input.href));\n        else if(typeof Request!==\"undefined\"&&input instanceof Request){var next=rewrite(input.url);if(next!==input.url)input=new Request(next,input);}\n      }catch(e){}\n      return nativeFetch.call(this,input,init);\n    };\n  }\n  if(window.XMLHttpRequest&&XMLHttpRequest.prototype.open){\n    var nativeOpen=XMLHttpRequest.prototype.open;\n    XMLHttpRequest.prototype.open=function(method,url){\n      var args=Array.prototype.slice.call(arguments,2);\n      return nativeOpen.apply(this,[method,rewrite(url)].concat(args));\n    };\n  }\n  if(window.WebSocket&&typeof Proxy!==\"undefined\"){\n    var NativeWebSocket=window.WebSocket;\n    window.WebSocket=new Proxy(NativeWebSocket,{construct:function(target,args){\n      if(args.length)args[0]=rewrite(args[0]);\n      return Reflect.construct(target,args);\n    }});\n  }\n  if(window.EventSource&&typeof Proxy!==\"undefined\"){\n    var NativeEventSource=window.EventSource;\n    window.EventSource=new Proxy(NativeEventSource,{construct:function(target,args){\n      if(args.length)args[0]=rewrite(args[0]);\n      return Reflect.construct(target,args);\n    }});\n  }\n  if(navigator.sendBeacon){\n    var nativeBeacon=navigator.sendBeacon.bind(navigator);\n    navigator.sendBeacon=function(url,data){return nativeBeacon(rewrite(url),data);};\n  }\n})();"

export const guiTokenBootstrap = "(function(){\n  var tok=(typeof window.__DSH_CONSOLE_GUI_TOKEN__===\"string\")?window.__DSH_CONSOLE_GUI_TOKEN__:\"\";\n  if(tok===\"\")return;\n  function hasTok(u){try{return u.indexOf(\"token=\")>=0;}catch(e){return false;}}\n  function add(u){return hasTok(u)?u:(u+(u.indexOf(\"?\")<0?\"?\":\"&\")+\"token=\"+encodeURIComponent(tok));}\n  function wt(u){\n    if(typeof u!==\"string\"||u===\"\")return u;\n    try{\n      if(u.charAt(0)===\"/\"){\n        if(u.charAt(1)===\"/\")return u;\n        return add(u);\n      }\n      if(/^(?:https?|wss?):\\/\\//i.test(u)){\n        var x=new URL(u);\n        if(x.host!==location.host)return u;\n        if(hasTok(x.search)||hasTok(x.href))return u;\n        return add(x.href);\n      }\n    }catch(e){}\n    return u;\n  }\n  if(window.fetch){\n    var f=window.fetch;\n    window.fetch=function(i,init){\n      try{\n        if(typeof i===\"string\")i=wt(i);\n        else if(typeof URL!==\"undefined\"&&i instanceof URL)i=new URL(wt(i.href));\n        else if(typeof Request!==\"undefined\"&&i instanceof Request){var n2=wt(i.url);if(n2!==i.url)i=new Request(n2,i);}\n      }catch(e){}\n      return f.call(this,i,init);\n    };\n  }\n  if(window.XMLHttpRequest&&XMLHttpRequest.prototype.open){\n    var o2=XMLHttpRequest.prototype.open;\n    XMLHttpRequest.prototype.open=function(m,u){\n      var a=Array.prototype.slice.call(arguments,2);\n      return o2.apply(this,[m,wt(u)].concat(a));\n    };\n  }\n  if(window.WebSocket&&typeof Proxy!==\"undefined\"){\n    var W=window.WebSocket;\n    window.WebSocket=new Proxy(W,{construct:function(t,a){if(a.length)a[0]=wt(a[0]);return Reflect.construct(t,a);}});\n  }\n  if(window.EventSource&&typeof Proxy!==\"undefined\"){\n    var E=window.EventSource;\n    window.EventSource=new Proxy(E,{construct:function(t,a){if(a.length)a[0]=wt(a[0]);return Reflect.construct(t,a);}});\n  }\n  if(navigator.sendBeacon){\n    var b=navigator.sendBeacon.bind(navigator);\n    navigator.sendBeacon=function(u,d){return b(wt(u),d);};\n  }\n})();\n"

export const guiAssetBootstrap = "(function(){\n  var pfx=(typeof window.__DSH_CONSOLE_GUI_PREFIX__===\"string\")?window.__DSH_CONSOLE_GUI_PREFIX__:\"\";\n  var tok=(typeof window.__DSH_CONSOLE_GUI_TOKEN__===\"string\")?window.__DSH_CONSOLE_GUI_TOKEN__:\"\";\n  if(pfx===\"\")return;\n  if(window.__DSH_CONSOLE_ASSET__)return;\n  window.__DSH_CONSOLE_ASSET__=1;\n  function hasTok(u){try{return u.indexOf(\"token=\")>=0;}catch(e){return false;}}\n  function rw(v){\n    if(typeof v!==\"string\"||v===\"\")return v;\n    try{\n      if(v.charAt(0)!==\"/\"||v.charAt(1)===\"/\")return v;\n      if(v===pfx||v.indexOf(pfx+\"/\")===0)return v;\n      var out=pfx+v;\n      if(tok!==\"\"&&!hasTok(out))out=out+((out.indexOf(\"?\")<0)?\"?\":\"&\")+\"token=\"+encodeURIComponent(tok);\n      return out;\n    }catch(e){}\n    return v;\n  }\n  try{\n    if(window.HTMLImageElement){\n      var d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,\"src\");\n      if(d&&typeof d.set===\"function\"&&d.configurable){\n        Object.defineProperty(HTMLImageElement.prototype,\"src\",{configurable:true,enumerable:!!d.enumerable,get:d.get,set:function(v){return d.set.call(this,rw(v));}});\n      }\n    }\n  }catch(e){}\n  try{\n    if(window.Element&&Element.prototype.setAttribute){\n      var sa=Element.prototype.setAttribute;\n      Element.prototype.setAttribute=function(n,v){\n        try{ if(typeof n===\"string\"&&n.toLowerCase()===\"src\")v=rw(v); }catch(e){}\n        return sa.call(this,n,v);\n      };\n    }\n  }catch(e){}\n})();";

function injectGuiPrefixHtml(raw, encoding, prefix, pageToken) {
  try {
    const enc = String(encoding || '').toLowerCase().trim()
    let plain = raw
    if (enc === 'gzip') plain = zlib.gunzipSync(raw)
    else if (enc === 'deflate') plain = zlib.inflateSync(raw)
    else if (enc === 'br') plain = zlib.brotliDecompressSync(raw)
    else if (enc !== '' && enc !== 'identity') return null
    let html = plain.toString('utf8')
    if (html.indexOf('__DSH_CONSOLE_GUI_PREFIX__') >= 0) return null
    const safeTok = String(pageToken || '').replace(/[^A-Za-z0-9_.~\-]/g, '')
    const tag = '<script>window.__DSH_CONSOLE_GUI_TOKEN__="' + safeTok + '";' + guiPrefixBootstrap + guiTokenBootstrap + guiAssetBootstrap + '</script>'
    if (!/<head(?:\s[^>]*)?>/i.test(html)) return null
    html = html.replace(/<head(?:\s[^>]*)?>/i, (m) => m + tag)

    if (!/viewport-fit\s*=/i.test(html)) {
      const vpRe = /(<meta[^>]+name=["']viewport["'][^>]*content=["'])([^"']*)(["'])/i
      if (vpRe.test(html)) {
        html = html.replace(vpRe, (m, a, c, b) => a + c + (c.trim() === '' ? '' : ', ') + 'viewport-fit=cover' + b)
      } else if (!/<meta[^>]+name=["']viewport["']/i.test(html)) {
        html = html.replace(/<head(?:\s[^>]*)?>/i, (m) => m + '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />')
      }
    }

    const addTok = (v) => {
      if (safeTok === '') return v
      if (v.indexOf('token=') >= 0) return v
      const hAt = v.indexOf('#')
      const head = hAt >= 0 ? v.slice(0, hAt) : v
      const tail = hAt >= 0 ? v.slice(hAt) : ''
      return head + (head.indexOf('?') < 0 ? '?' : '&') + 'token=' + encodeURIComponent(safeTok) + tail
    }

    html = html.replace(/\b(src|href|action)=(["'])\/(?!\/)([^"']*)\2/gi, (m, name, q, rest) => {
      return name + '=' + q + addTok(prefix + '/' + rest) + q
    })
    return Buffer.from(html, 'utf8')
  } catch (e) { return null }
}

const REMOTE_PAIR_ALLOWED = new Set(['/pair/ticket', '/claim'])

const CLAIM_FAIL_WINDOW = 15 * 60 * 1000
const CLAIM_FAIL_MAX = 20

let dlState = { pct: -1, got: 0, total: 0, err: '', at: 0 }
function setDlProgress(pct, got, total, err) {
  dlState = {
    pct: Number(pct) || 0,
    got: Number(got) || 0,
    total: Number(total) || 0,
    err: String(err || ''),
    at: Date.now()
  }
}
function dlProgressNow() { return dlState }

function isFfmpegReady() { return screenFfmpegReady() }

const CLOUD_GATED = new Set(['/sessions', '/attachment', '/cmd', '/mp-cookie', '/file', '/upload', '/screen/live.m3u8', '/screen/live.flv'])

export const FILE_WAN_MAX_BYTES = 32 * 1024 * 1024
const FILE_TOKEN_BUCKET_BYTES = 1024 * 1024
const FILE_CHUNK_BYTES = 64 * 1024

const UPLOAD_TMP_PREFIX = '.incoming-'

function makeTokenBucket(rateBps, capacityBytes) {
  const rate = Number(rateBps) > 0 ? Number(rateBps) : WAN_DEFAULT_LIMIT_BPS
  const cap = Number(capacityBytes) > 0 ? Number(capacityBytes) : FILE_TOKEN_BUCKET_BYTES
  let tokens = cap
  let last = Date.now()
  let waiters = []
  let timer = null

  function refill() {
    const t = Date.now()
    const dt = t - last
    if (dt > 0) { last = t; tokens = Math.min(cap, tokens + (rate * dt) / 1000) }
  }

  function pump() {
    timer = null
    refill()
    while (waiters.length && tokens >= waiters[0].want) {
      tokens -= waiters[0].want
      waiters.shift().resolve()
    }
    if (waiters.length) {
      const need = waiters[0].want - tokens
      const ms = Math.max(2, Math.ceil((need / rate) * 1000))
      timer = setTimeout(pump, ms)
      if (timer && typeof timer.unref === 'function') timer.unref()
    }
  }

  function take(n) {
    const want = Math.min(cap, Math.max(1, Math.floor(Number(n) || 0)))
    refill()
    if (!waiters.length && tokens >= want) { tokens -= want; return Promise.resolve() }
    return new Promise((resolve) => {
      waiters.push({ want, resolve })
      if (!timer) timer = setTimeout(pump, 1)
      if (timer && typeof timer.unref === 'function') timer.unref()
    })
  }

  function stop() {
    if (timer) { clearTimeout(timer); timer = null }
    const ws = waiters
    waiters = []
    for (const w of ws) { try { w.resolve() } catch (e) {} }
  }

  return { take, stop, get rate() { return rate }, get capacity() { return cap } }
}

function makeThrottleStream(rateBps) {

  if (!(Number(rateBps) > 0)) {
    return new Transform({
      highWaterMark: FILE_CHUNK_BYTES,
      transform(chunk, enc, cb) { cb(null, chunk) }
    })
  }
  const bucket = makeTokenBucket(rateBps, FILE_TOKEN_BUCKET_BYTES)
  const out = new Transform({
    highWaterMark: FILE_CHUNK_BYTES,
    transform(chunk, enc, cb) {
      bucket.take(chunk.length).then(() => {
        if (out.destroyed) return cb()
        cb(null, chunk)
      }).catch((e) => cb(e))
    },
    flush(cb) { bucket.stop(); cb() }
  })
  out.on('close', () => bucket.stop())
  return out
}

function statFileSync(fp) {
  try {
    const st = fs.statSync(fp)
    return st && typeof st.isFile === 'function' && st.isFile() ? st : null
  } catch (e) {
    return null
  }
}

export function inboxDir() {
  const env = process.env.DSH_CONSOLE_INBOX
  if (typeof env === 'string' && env.trim()) return resolvePath(env.trim())
  return join(os.homedir(), '.dsh', 'dsh-console-inbox')
}

export function safeUploadName(raw) {
  const s = typeof raw === 'string' ? raw : (raw == null ? '' : String(raw))
  return s.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || 'file.bin'
}

export function uniquePathIn(dir, name) {
  const nm = safeUploadName(name)
  let out = join(dir, nm)
  const dot = nm.lastIndexOf('.')
  const stem = dot > 0 ? nm.slice(0, dot) : nm
  const ext = dot > 0 ? nm.slice(dot) : ''
  for (let i = 2; fs.existsSync(out); i++) out = join(dir, stem + '-' + i + ext)
  return out
}

export function decodedBase64Bytes(raw) {
  const s = typeof raw === 'string' ? raw.trim() : ''
  if (!s) return 0
  let pad = 0
  if (s.endsWith('==')) pad = 2
  else if (s.endsWith('=')) pad = 1
  const n = Math.floor((s.length * 3) / 4) - pad
  return n > 0 ? n : 0
}

const UPLOAD_IDLE_MS = 30000

function receiveToFile(req, tmpPath, throttleBps, capBytes, idleMs) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(tmpPath, { flags: 'w' })
    let bytes = 0
    const idleLimit = Number(idleMs) > 0 ? Number(idleMs) : 0
    let lastChunkAt = Date.now()
    let hasChunkOnce = false
    let idleTimer = null

    const cap = Number(capBytes) > 0 ? Number(capBytes) : 0
    const counter = new Transform({
      transform(chunk, enc, cb) {
        bytes += chunk.length
        lastChunkAt = Date.now()
        hasChunkOnce = true
        if (cap > 0 && bytes > cap) {
          const err = new Error('file-too-large')
          err.bytes = bytes
          setImmediate(() => settle(err))
          cb(null)
          return
        }
        cb(null, chunk)
      }
    })
    const chain = [out, counter]
    const limiter = Number(throttleBps) > 0 ? makeThrottleStream(Number(throttleBps)) : null
    if (limiter) chain.push(limiter)

    let settled = false
    let removed = false
    let gotEnd = false
    const dropTmp = (tries) => {
      if (removed) return
      removed = true
      const tryUnlink = (left) => {
        try { fs.unlinkSync(tmpPath); return } catch (e) {
          if (left > 0) {
            const t = setTimeout(() => tryUnlink(left - 1), 40)
            if (t && typeof t.unref === 'function') t.unref()
          }
        }
      }
      tryUnlink(Number.isFinite(tries) ? tries : 5)
    }
    const dropIdle = () => {
      if (idleTimer !== null) { try { clearInterval(idleTimer) } catch (e) { } idleTimer = null }
    }
    const settle = (err) => {
      if (settled) return
      settled = true
      dropIdle()
      for (const s of chain) { try { s.destroy() } catch (e) { } }
      if (err) { dropTmp(); reject(err instanceof Error ? err : new Error(String(err))) }
      else resolve({ bytes: bytes })
    }

    out.on('error', (e) => settle(e || new Error('写临时文件失败')))
    out.on('finish', () => settle(null))
    counter.on('error', (e) => settle(e))
    if (limiter) limiter.on('error', (e) => settle(e))
    req.on('end', () => { gotEnd = true })
    req.on('aborted', () => settle(new Error('upload-aborted')))
    req.on('error', (e) => settle(e || new Error('上传中断')))

    req.on('close', () => {
      if (settled || gotEnd || req.complete === true) return
      settle(new Error('upload-aborted'))
    })

    if (idleLimit > 0) {
      idleTimer = setInterval(() => {
        if (settled) { dropIdle(); return }
        if (Date.now() - lastChunkAt > idleLimit) {
          const err = new Error(hasChunkOnce ? 'upload-stalled' : 'upload-no-first-byte')
          err.idleMs = Date.now() - lastChunkAt
          err.bytes = bytes
          settle(err)
        }
      }, Math.max(250, Math.min(2000, Math.floor(idleLimit / 4))))
      if (idleTimer && typeof idleTimer.unref === 'function') idleTimer.unref()
    }

    try {
      if (limiter) req.pipe(limiter).pipe(counter).pipe(out)
      else req.pipe(counter).pipe(out)
    } catch (e) { settle(e) }
  })
}

export function defaultUploadSink(info) {
  const i = info || {}
  const tmpPath = String(i.tmpPath || '')
  if (!tmpPath) throw new Error('缺少 tmpPath')
  const dir = inboxDir()
  fs.mkdirSync(dir, { recursive: true })
  const out = uniquePathIn(dir, i.name)
  if (tmpPath !== out) {
    try {
      fs.renameSync(tmpPath, out)
    } catch (e) {
      if (e && e.code === 'EXDEV') { fs.copyFileSync(tmpPath, out); fs.unlinkSync(tmpPath) }
      else throw e
    }
  }
  return { path: out, name: basename(out), bytes: Number(i.bytes) || 0 }
}

const VIRTUAL_IFACE_PATTERNS = [
  /^vmware/i,
  /^vmnet\d+$/i,
  /^vboxnet\d+$/i,
  /^virtualbox/i,
  /^vethernet/i,
  /^hyper-v/i,
  /^wsl/i,
  /^docker/i,
  /^br-[0-9a-f]{12}$/i,
  /^virbr/i,
  /^lxcbr/i,
  /^cni-?/i,
  /^flannel/i,
  /^cali/i,

  /^tun/i,
  /^tap/i,
  /^utun\d+$/i,
  /^ppp/i,
  /vpn/i,
  /^array/i,
  /^openvpn/i,
  /^sangfor/i,
  /^easyconnect/i,
  /^microsoft wi-fi direct/i,
  /^wi-fi direct/i,
  /^microsoft network adapter multiplexor/i,
  /^teredo/i,
  /^isatap/i,
  /^npcap/i,
  /^bluetooth/i
]

const VIRTUAL_IFACE_MAC_PREFIXES = [
  '0a:00:27',
  '00:50:56',
  '00:0c:29',
  '00:05:69',
  '00:1c:14',
]

function isVirtualMac(mac) {
  const m = String(mac == null ? '' : mac).trim().toLowerCase().replace(/-/g, ':')
  if (m === '' || m === '00:00:00:00:00:00') return false
  for (const prefix of VIRTUAL_IFACE_MAC_PREFIXES) {
    if (m.startsWith(prefix)) return true
  }
  return false
}

function isVirtualIface(name, mac) {
  const n = String(name == null ? '' : name).trim()
  if (n !== '') {
    for (const re of VIRTUAL_IFACE_PATTERNS) {
      if (re.test(n)) return true
    }
  }
  return isVirtualMac(mac)
}

export function lanAddresses() {
  const all = []
  const kept = []
  const ifaces = os.networkInterfaces()
  for (const name of Object.keys(ifaces)) {
    for (const ni of ifaces[name] || []) {
      if (ni.family !== 'IPv4' && ni.family !== 4) continue
      if (ni.internal) continue

      const virt = isVirtualIface(name, ni.mac)
      all.push({ name, address: ni.address })
      if (!virt) kept.push({ name, address: ni.address })
    }
  }

  const out = kept.length > 0 ? kept : all
  out.sort((a, b) => score(a.address) - score(b.address))
  return out
}

function score(ip) {
  if (/^192\.168\./.test(ip)) return 0
  if (/^10\./.test(ip)) return 1
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2
  return 3
}

export function lanUrls(port) {
  return lanAddresses().map((a) => 'http://' + a.address + ':' + port + '/dsh-console')
}

export function webConsoleUrl(port) {
  return ''
}

export function isLanAddress(ip) {
  let s = String(ip == null ? '' : ip).trim()
  if (s === '') return false
  const pct = s.indexOf('%')
  if (pct > 0) s = s.slice(0, pct)
  const lc = s.toLowerCase()
  if (lc === '::1' || lc === '0:0:0:0:0:0:0:1') return true
  if (/^fe80:/.test(lc)) return true
  if (/^f[cd][0-9a-f]{2}:/.test(lc)) return true
  if (/^::ffff:/i.test(s)) s = s.slice(7)
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  if (!m) return false
  const a = Number(m[1]); const b = Number(m[2])
  if (a === 127) return true
  if (a === 10) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  return false
}

export function isLoopbackAddress(ip) {
  let s = String(ip == null ? '' : ip).trim()
  if (s === '') return false
  const pct = s.indexOf('%')
  if (pct > 0) s = s.slice(0, pct)
  const lc = s.toLowerCase()
  if (lc === '::1' || lc === '0:0:0:0:0:0:0:1') return true
  if (lc.indexOf('::ffff:') === 0) s = s.slice(7)
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  return !!m && Number(m[1]) === 127
}

export function isPeerDeviceAddress(ip) {
  if (isLoopbackAddress(ip)) return false
  return isLanAddress(ip)
}

export function forwardedFor(req) {
  let h = null
  try { h = req && req.headers ? req.headers : null } catch (e) { h = null }
  if (!h) return ''
  const pick = (v) => {
    const s = Array.isArray(v) ? (v.length ? v[0] : '') : v
    if (typeof s !== 'string') return ''
    return s.split(',')[0].trim()
  }
  return pick(h['x-forwarded-for']) || pick(h['x-real-ip'])
}

export function isRemoteLink(req) { return forwardedFor(req) !== '' }

export function wantsToolBody(req) {
  let h = null
  try { h = req && req.headers ? req.headers : null } catch (e) { h = null }
  if (!h) return false
  const raw = Array.isArray(h['x-dsh-toolbody']) ? h['x-dsh-toolbody'][0] : h['x-dsh-toolbody']
  return String(raw == null ? '' : raw).trim() === '1'
}

function blankTunnel() {
  return {
    enabled: false,
    ready: false,
    phase: 'disabled',
    lastError: '',
    serverAddr: '',
    remotePort: 0,
    since: 0,
    publicUrl: ''
  }
}

function realPort(o) {
  if (typeof boundPortRef.value === 'number' && boundPortRef.value > 0) return boundPortRef.value
  return o && o.port ? o.port : 0
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')

  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-dsh-console-token, x-dafeiyu-token, accept-encoding')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
}

const GZIP_MIN_BYTES = 32 * 1024
const GZIP_SYNC_MAX_BYTES = 2 * 1024 * 1024
const GZIP_LEVEL = 6

function acceptsGzip(res) {
  let ae = ''
  try {
    const rq = res && res.req
    const h = rq && rq.headers ? rq.headers : null
    ae = String((h && h['accept-encoding']) || '')
  } catch (e) { ae = '' }
  return ae.toLowerCase().indexOf('gzip') >= 0
}
function sendJson(res, code, obj) {

  let payload = obj
  const ctx = res && res.__e2eCtx
  if (ctx && code >= 200 && code < 300) {
    try {
      const env = ctx.wrap(obj)
      if (env) payload = env
    } catch (e) {                            }
  }
  const body = JSON.stringify(payload)
  const rawLen = Buffer.byteLength(body)
  if (!(rawLen >= GZIP_MIN_BYTES) || !acceptsGzip(res)) {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': rawLen,
      'Cache-Control': 'no-store'
    })
    res.end(body)
    return
  }
  const plainHead = () => {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': rawLen,
      'Cache-Control': 'no-store'
    })
    res.end(body)
  }
  const gzHead = (len) => ({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': len,
    'Content-Encoding': 'gzip',
    'Vary': 'Accept-Encoding',
    'X-Orig-Size': String(rawLen),
    'Cache-Control': 'no-store'
  })
  if (rawLen <= GZIP_SYNC_MAX_BYTES) {
    try {
      const gz = zlib.gzipSync(Buffer.from(body, 'utf8'), { level: GZIP_LEVEL })
      res.writeHead(code, gzHead(gz.length))
      res.end(gz)
      return
    } catch (e) {
      try { plainHead() } catch (e2) { try { res.destroy() } catch (e3) { } }
      return
    }
  }
  return new Promise((resolve) => {
    zlib.gzip(Buffer.from(body, 'utf8'), { level: GZIP_LEVEL }, (err, gz) => {
      if (!err && gz && gz.length > 0) {
        try {
          res.writeHead(code, gzHead(gz.length))
          res.end(gz)
        } catch (e) { try { res.destroy() } catch (e2) { } }
        resolve()
        return
      }
      try { plainHead() } catch (e) { try { res.destroy() } catch (e3) { } }
      resolve()
    })
  })
}

async function readBody(req, limit) {

  const nLim = Number(limit)
  const max = (nLim === Infinity || (Number.isFinite(nLim) && nLim > 0)) ? nLim : 1e6
  return new Promise((resolve) => {
    let b = ''
    req.on('data', (c) => {
      b += c
      if (b.length > max) { req.destroy(); resolve({}) }
    })
    req.on('end', () => {
      let parsed
      try { parsed = b ? JSON.parse(b) : {} } catch (e) { parsed = {} }

      const ctx = req.__e2eCtx

      if (ctx && ctx.on !== false && typeof ctx.open === 'function' && e2eIsEnvelope(parsed)) {
        try {
          const plain = ctx.open(parsed)
          if (plain) { resolve(plain); return }
        } catch (e) {              }
      }
      resolve(parsed)
    })
    req.on('error', () => resolve({}))
  })
}

function tokenOf(req, url) {
  const h = String(
    req.headers['x-dsh-console-token'] ||

    req.headers['x-dafeiyu-token'] ||
    ''
  ).trim()
  if (h) return h
  return String(url.searchParams.get('token') || '').trim()
}

let pairSeq = 0

const FW_TTL_MS = 5 * 60 * 1000

const FW_TIMEOUT_MS = 20000
let fwState = null
let fwAt = 0
let fwPending = null

let fwGen = 0

let fwLastError = ''

function fwPowershell() {
  const exe = String(process.execPath || '')
  const lines = [

    "$ErrorActionPreference='Stop'",
    "$errs=@()",
    "$exe='" + exe.replace(/'/g, "''") + "'",
    "$cats=@()",
    "try {",
    "  foreach($p in (Get-NetConnectionProfile)){ if($p.NetworkCategory -eq 1){$cats+='Private'} elseif($p.NetworkCategory -eq 0){$cats+='Public'} elseif($p.NetworkCategory -eq 2){$cats+='Domain'} }",
    "} catch { $errs+=('netconnectionprofile: ' + $_.Exception.Message) }",

    "$cats=@($cats | Select-Object -Unique)",
    "$prof=@()",
    "foreach($n in @('Domain','Private','Public')){",
    "  try { $f=Get-NetFirewallProfile -Name $n; if($f){ $prof+=[pscustomobject]@{ name=$n; enabled=[int]$f.Enabled; defaultInbound=[int]$f.DefaultInboundAction } } }",
    "  catch { $errs+=('netfirewallprofile ' + $n + ': ' + $_.Exception.Message) }",
    "}",
    "$rules=@()",
    "$via='none'",
    "$regKey='HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\FirewallRules'",

    "try {",
    "  $item=Get-ItemProperty -Path $regKey",
    "  $props=@($item.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' })",
    "  if($props.Count -lt 1){ throw 'registry-empty' }",
    "  $via='registry'",
    "  foreach($pp in $props){",
    "    $txt=[string]$pp.Value",
    "    if(-not $txt){ continue }",
    "    $fld=@{}",
    "    foreach($seg in ($txt -split '\\|')){",
    "      $i=$seg.IndexOf('=')",
    "      if($i -lt 1){ continue }",
    "      $fld[$seg.Substring(0,$i)]=$seg.Substring($i+1)",
    "    }",
    "    if([string]$fld['Action'] -ne 'Allow'){ continue }",
    "    if([string]$fld['Dir'] -ne 'In'){ continue }",
    "    if([string]$fld['Active'] -ne 'TRUE'){ continue }",

    "    $pr=[string]$fld['Protocol']",
    "    if($pr -and $pr -ne '6' -and $pr -ne 'TCP' -and $pr -ne 'Any'){ continue }",

    "    $appRaw=[string]$fld['App']",

    "    $appAny=(-not $appRaw -or $appRaw -eq 'System')",
    "    $appSelf=$false",
    "    if(-not $appAny){",
    "      $appPath=$appRaw",
    "      try { $appPath=[Environment]::ExpandEnvironmentVariables($appRaw) } catch { }",
    "      if($appPath -ieq $exe){ $appSelf=$true }",
    "    }",

    "    $lp=[string]$fld['LPort']",
    "    $portAny2=$false",
    "    $portSelf=$false",
    "    if(-not $lp){ $portAny2=$true }",
    "    else {",
    "      foreach($seg2 in ($lp -split ',')){",
    "        $s=$seg2.Trim()",
    "        if($s -eq 'Any'){ $portSelf=$true; break }",
    "        if($s -match '^(\\d+)-(\\d+)$'){ if(8899 -ge [int]$Matches[1] -and 8899 -le [int]$Matches[2]){ $portSelf=$true; break } }",
    "        elseif($s -match '^\\d+$'){ if([int]$s -eq 8899){ $portSelf=$true; break } }",
    "      }",
    "    }",

    "    if($appAny -and $portAny2){ continue }",

    "    if(-not $appAny -and -not $appSelf){ continue }",
    "    if(-not $portAny2 -and -not $portSelf){ continue }",
    "    $nm=[string]$fld['Name']",
    "    if(-not $nm){ $nm=[string]$pp.Name }",
    "    $pf=[string]$fld['Profile']",
    "    if(-not $pf){ $pf='Any' }",
    "    $rules+=[pscustomobject]@{ name=$nm; profile=$pf }",
    "  }",
    "} catch {",
    "  $errs+=('registry: ' + $_.Exception.Message)",

    "  $rules=@()",
    "  $via='none'",
    "}",

    "if($via -ne 'registry'){",
    "  try {",
    "    $appMap=@{}",
    "    foreach($a in (Get-NetFirewallApplicationFilter)){ if($a.Program){ $appMap[[string]$a.InstanceID]=[string]$a.Program } }",
    "    $portAny=@{}",
    "    $portHit=@{}",
    "    foreach($f in (Get-NetFirewallPortFilter)){",
    "      $fid=[string]$f.InstanceID",
    "      $portAny[$fid]=$true",

    "      $lpv=$f.LocalPort",
    "      if($lpv -is [array]){ $lp=($lpv -join ',') } else { $lp=[string]$lpv }",
    "      if(-not $lp){ continue }",
    "      $pr=[string]$f.Protocol",
    "      if($pr -and $pr -ne 'TCP' -and $pr -ne 'Any' -and $pr -ne '6'){ continue }",
    "      $hit=$false",
    "      foreach($seg in ($lp -split ',')){",
    "        $s=$seg.Trim()",
    "        if($s -eq 'Any'){ $hit=$true; break }",
    "        if($s -match '^(\\d+)-(\\d+)$'){ if(8899 -ge [int]$Matches[1] -and 8899 -le [int]$Matches[2]){ $hit=$true; break } }",
    "        elseif($s -match '^\\d+$'){ if([int]$s -eq 8899){ $hit=$true; break } }",
    "      }",
    "      if($hit){ $portHit[$fid]=$true }",
    "    }",
    "    $rules=@()",
    "    foreach($r in (Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow)){",
    "      $id=[string]$r.InstanceID",
    "      $ok=$false",

    "      if($appMap.ContainsKey($id)){",
    "        if(($appMap[$id] -ieq $exe) -and (-not $portAny.ContainsKey($id) -or $portHit.ContainsKey($id))){ $ok=$true }",
    "      }",
    "      elseif($portHit.ContainsKey($id)){ $ok=$true }",
    "      if(-not $ok){ continue }",
    "      $rules+=[pscustomobject]@{ name=[string]$r.DisplayName; profile=[string]$r.Profile }",
    "    }",
    "    $via='netsecurity'",
    "  } catch {",
    "    $errs+=('netsecurity: ' + $_.Exception.Message)",
    "    $rules=@()",
    "    $via='none'",
    "  }",
    "}",

    "if($errs.Count -gt 8){ $errs=@($errs | Select-Object -First 8) }",
    "[pscustomobject]@{ exe=$exe; activeProfiles=$cats; profiles=$prof; rules=$rules; errors=@($errs); via=$via } | ConvertTo-Json -Depth 6 -Compress",
  ]
  return lines.join('\n')
}

export function fwJudge(parsed) {
  const src = (parsed && typeof parsed === 'object') ? parsed : {}
  const exe = String(src.exe || '')
  const asList = (v, keep) => {
    if (Array.isArray(v)) return v
    if (v === null || v === undefined) return []
    return keep ? [v].filter(keep) : [v]
  }
  const active = asList(src.activeProfiles, (x) => typeof x === 'string')
  const profiles = asList(src.profiles, (x) => x && typeof x === 'object')
  const rules = asList(src.rules, (x) => x && typeof x === 'object')

  const errors = asList(src.errors, (x) => typeof x === 'string' && x !== '').map((x) => String(x))
  const via = (typeof src.via === 'string' && src.via) ? String(src.via) : ''
  const base = { platform: 'win32', skip: false, exe, activeProfiles: active, profiles, rules, errors, via }

  if (profiles.length === 0) {
    return Object.assign({ ok: false, blocked: false, error: 'empty-profiles' }, base)
  }

  const probeIncomplete = rules.length === 0 && (errors.length > 0 || via === 'none')
  if (probeIncomplete) {
    return Object.assign({ ok: false, blocked: false, error: 'probe-incomplete' }, base)
  }
  const blockedFor = []
  for (const name of active) {
    const p = profiles.find((x) => x && x.name === name)
    if (!p) continue
    if (Number(p.enabled) !== 1) continue

    if (Number(p.defaultInbound) === 2) continue
    const covered = rules.some((r) => {
      const pr = String((r && r.profile) || '')
      return pr === 'Any' || pr === 'All' || pr.indexOf(name) >= 0
    })
    if (!covered) blockedFor.push(name)
  }
  return Object.assign({ ok: true, blocked: blockedFor.length > 0, blockedFor }, base)
}

function fwRunProbe() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: true, platform: process.platform, skip: true, blocked: false, activeProfiles: [], profiles: [], rules: [], exe: '' })
      return
    }
    const script = fwPowershell()
    const b64 = Buffer.from(script, 'utf16le').toString('base64')
    let raw = ''
    let errRaw = ''
    let done = false
    const finish = (val) => { if (done) return; done = true; resolve(val) }
    const fail = (error) => {
      const msg = String(error || '').replace(/\s+/g, ' ').trim().slice(0, 400)
      fwLastError = msg

      finish({ ok: false, platform: 'win32', blocked: false, error: msg, activeProfiles: [], profiles: [], rules: [], errors: [msg], via: 'none', exe: String(process.execPath || '') })
    }
    let child = null
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', b64],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) {
      fail((e && e.message) || String(e))
      return
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch (_) { }
      fail('timeout ' + FW_TIMEOUT_MS + 'ms')
    }, FW_TIMEOUT_MS)
    child.stdout.on('data', (d) => { raw += String(d) })

    if (child.stderr) child.stderr.on('data', (d) => { errRaw += String(d) })
    child.on('error', (e) => { clearTimeout(timer); fail((e && e.message) || String(e)) })
    child.on('close', (code) => {
      clearTimeout(timer)
      let parsed = null
      try { parsed = JSON.parse(String(raw || '').trim()) } catch (_) { parsed = null }
      if (!parsed) {

        const noise = /^#< CLIXML/.test(errRaw.trim())
        fail((code !== 0 || !noise) && errRaw.trim() ? errRaw : 'parse' + (code !== 0 ? (' exit ' + code) : ''))
        return
      }

      if (code !== 0 && errRaw.trim() && !/^#< CLIXML/.test(errRaw.trim())) { fail(errRaw); return }
      fwLastError = ''
      const judged = fwJudge(parsed)

      if (!judged.ok) { fwLastError = String(judged.error || 'probe-incomplete'); finish(judged); return }
      finish(judged)
    })
  })
}

export function firewallNow(force) {
  const now = Date.now()
  if (force === true) { fwState = null; fwAt = 0; fwPending = null; fwGen += 1 }
  if (fwState && (now - fwAt) < FW_TTL_MS) return fwState
  if (!fwPending) {

    const gen = fwGen
    fwPending = fwRunProbe()
      .then((v) => { if (gen === fwGen) { fwState = v; fwAt = Date.now() } return v })
      .catch(() => {
        fwLastError = 'probe-failed'
        return { ok: false, platform: process.platform, blocked: false, error: 'probe-failed', activeProfiles: [], profiles: [], rules: [], exe: '' }
      })
      .then((v) => { if (gen === fwGen) fwPending = null; return v })
  }
  if (fwState) return fwState
  if (force === true) return fwPending
  return { ok: false, platform: process.platform, pending: true, blocked: false, error: fwLastError, activeProfiles: [], profiles: [], rules: [], exe: String(process.execPath || '') }
}

let qrWarned = false

export function pairPayload({ base, bases, ticket, name, node, cloud }) {
  const q = []
  if (base) q.push('b=' + encodeURIComponent(String(base)))

  const hostPorts = Array.isArray(bases)
    ? bases.map((u) => {
      const mm = String(u || '').match(/^https?:\/\/([^/]+)/)
      return mm ? mm[1] : ''
    }).filter((x) => x !== '')
    : []
  if (hostPorts.length > 1) q.push('m=' + encodeURIComponent(hostPorts.join(',')))

  if (ticket) q.push('k=' + encodeURIComponent(String(ticket)))
  if (name) q.push('n=' + encodeURIComponent(String(name)))
  if (node) q.push('i=' + encodeURIComponent(String(node)))

  if (cloud) q.push('c=' + encodeURIComponent(String(cloud)))

  pairSeq += 1
  q.push('v=' + Date.now().toString(36) + '-' + pairSeq)
  return 'dsh-console://pair?' + q.join('&')
}

const _qrRequire = createRequire(import.meta.url)

function qrPurgeCache() {
  try {
    let n = 0
    const cache = _qrRequire.cache || {}
    for (const k of Object.keys(cache)) {
      if (k.indexOf('qrcode') === -1) continue
      try { delete cache[k]; n += 1 } catch (_) { }
    }
    return n
  } catch (_) { return 0 }
}

function qrPick(mod) {
  if (mod && typeof mod.toDataURL === 'function') return mod
  if (mod && mod.default && typeof mod.default.toDataURL === 'function') return mod.default
  return null
}

function qrLoadModule() {
  let mod = null
  try { mod = _qrRequire('qrcode') } catch (_) { mod = null }
  const hit = qrPick(mod)
  if (hit) return hit

  const purged = qrPurgeCache()
  try { mod = _qrRequire('qrcode') } catch (_) { mod = null }
  const again = qrPick(mod)
  if (again) {
    console.warn('[dsh-console] qrcode 缓存是空壳，已清理 ' + purged + ' 项并重新加载（热重载残留）')
    return again
  }
  return null
}

export async function qrDataUrl(text, opts = {}) {
  try {
    const mod = qrLoadModule()
    if (!mod) throw new Error('qrcode 模块不可用（缓存为空壳且清缓存后仍未恢复）')
    return await mod.toDataURL(text, {
      margin: 1,
      width: opts.width || 360,
      errorCorrectionLevel: 'M',
      color: { dark: opts.dark || '#0a1220', light: opts.light || '#ffffff' }
    })
  } catch (e) {

    if (!qrWarned) {
      qrWarned = true
      console.warn('[dsh-console] 二维码生成失败（qrcode 依赖没装上？）:', e && e.message ? e.message : e)
    }
    return null
  }
}

export function normalizeAddrIp(raw) {
  let s = String(raw == null ? '' : raw).trim()
  if (s === '') return ''
  const pct = s.indexOf('%')
  if (pct > 0) s = s.slice(0, pct)
  if (/^::ffff:/i.test(s)) s = s.slice(7)
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  if (!m) return ''
  for (let k = 1; k <= 4; k += 1) {
    const n = Number(m[k])
    if (!(n >= 0 && n <= 255)) return ''
  }
  return s
}

export function addrPrefix(ip) {
  const s = normalizeAddrIp(ip)
  if (s === '') return ''
  const parts = s.split('.')
  return parts[0] + '.' + parts[1] + '.' + parts[2]
}

export function ipOfUrl(u) {
  const s = String(u == null ? '' : u).trim()
  if (s === '') return ''
  const m = /^[a-z]+:\/\/([^/:?#]+)/i.exec(s) || /^([^/:?#]+)(?::\d+)?(?:\/|$)/.exec(s)
  return m ? normalizeAddrIp(m[1]) : ''
}

export function orderAddrs(list, preferred, recentPrefix) {
  const arr = Array.isArray(list) ? list.slice() : []
  const pref = normalizeAddrIp(preferred)
  if (pref !== '') {
    const i = arr.findIndex((a) => a && normalizeAddrIp(a.address) === pref)
    if (i > 0) arr.unshift(arr.splice(i, 1)[0])
    if (i >= 0) return arr
  }
  const rp = String(recentPrefix == null ? '' : recentPrefix).trim()
  if (rp !== '') {
    const j = arr.findIndex((a) => a && addrPrefix(a.address) === rp)
    if (j > 0) arr.unshift(arr.splice(j, 1)[0])
  }
  return arr
}

function pickBase(o, info) {
  const ports = Array.isArray(info && info.ports) ? info.ports : []
  if (ports.length) return String(ports[0])
  const urls = lanUrls(realPort(o))
  return urls.length ? urls[0] : ''
}

export function startLanServer(o) {
  const log = o.log || (() => {})

  const internalSecret = (typeof o.internalSecret === 'string' && o.internalSecret !== '')
    ? o.internalSecret
    : crypto.randomBytes(32).toString('hex')
  let server = null
  let boundPort = 0
  let udpSock = null

  const addrStore = {
    getPreferred() {
      try { return typeof o.getPreferredAddr === 'function' ? String(o.getPreferredAddr() || '') : '' } catch (e) { return '' }
    },
    setPreferred(ip) {
      try { return typeof o.setPreferredAddr === 'function' ? o.setPreferredAddr(ip) === true : false } catch (e) { return false }
    },
    getRecent() {
      try { return typeof o.getRecentPeerAddr === 'function' ? String(o.getRecentPeerAddr() || '') : '' } catch (e) { return '' }
    },
    setRecent(ip) {
      try { return typeof o.setRecentPeerAddr === 'function' ? o.setRecentPeerAddr(ip) === true : false } catch (e) { return false }
    }
  }

  const notePeerAddr = (req) => {
    try {
      if (!req) return
      if (forwardedFor(req) !== '') return
      const s = req.socket || null
      if (s && s._dshVia === 'p2p') return
      const ip = normalizeAddrIp(s ? s.remoteAddress : '')
      if (ip === '' || !isPeerDeviceAddress(ip)) return
      const pref = addrPrefix(ip)
      if (pref === '' || pref === addrPrefix(addrStore.getRecent())) return
      addrStore.setRecent(ip)
    } catch (e) {  }
  }

  const addrPlan = () => {
    const list = lanAddresses()
    const pref = normalizeAddrIp(addrStore.getPreferred())
    const recent = addrPrefix(addrStore.getRecent())
    const ordered = orderAddrs(list, pref, recent)
    const first = ordered.length ? normalizeAddrIp(ordered[0] && ordered[0].address) : ''
    let mode = 'auto'
    if (pref !== '' && first === pref) mode = 'pinned'
    else if (recent !== '' && first !== '' && addrPrefix(first) === recent) mode = 'recent'
    return {
      list: ordered,
      preferred: pref,
      recent: recent,
      mode,

      preferredAlive: pref !== '' && list.some((a) => normalizeAddrIp(a.address) === pref)
    }
  }

  let p2p = null
  let p2pStarting = null
  let p2pBoundFor = null

  function reportPunchToCloud(r) {
    try {
      const c = o.cloud
      if (!c || typeof c.reportP2pPunch !== 'function') return
      if (!r || typeof r !== 'object') return
      Promise.resolve(c.reportP2pPunch(r)).catch(() => { })
    } catch (e) { }
  }

  function getP2p() {
    if (!p2p) {

      p2p = o.p2pLink || new P2pLink({ log: (m) => log(m) })
      p2pBoundFor = null
    }
    if (p2pBoundFor !== p2p) {
      p2pBoundFor = p2p
      p2p.on('stream', (st) => {
        if (!server) { try { st.destroy() } catch (e) { } return }
        try { server.emit('connection', st) } catch (e) {
          log('[p2p] 交给 http server 失败: ' + ((e && e.message) || e))
          try { st.destroy() } catch (e2) { }
        }
      })
      p2p.on('proved', (info) => log('[p2p] 直连就绪 peer=' + info.ip + ':' + info.port + ' by=' + info.by))

      p2p.on('punch-ok', (r) => {
        log('[p2p] 打洞成功 ms=' + r.ms + ' sent=' + r.sent + ' rx=' + r.rx + ' by=' + r.by)
        reportPunchToCloud(r)
      })
      p2p.on('punch-failed', (r) => {
        log('[p2p] 打洞失败，本次回落到公网链路')
        reportPunchToCloud(r)
      })
    }
    return p2p
  }

  function ensureP2p() {
    if (p2pStarting) return p2pStarting
    const link = getP2p()
    p2pStarting = link.start()
      .then(() => link)
      .catch((e) => {
        log('[p2p] 启动失败: ' + ((e && e.message) || e))
        return link
      })
    return p2pStarting
  }

  function p2pStats() {
    const st = (p2p && p2p.stats && typeof p2p.stats === 'object') ? p2p.stats : null
    const ok = st && typeof st.punchOk === 'number' ? st.punchOk : 0
    const fail = st && typeof st.punchFail === 'number' ? st.punchFail : 0
    const n = ok + fail
    return { punchOk: ok, punchFail: fail, punchRate: n > 0 ? ok / n : -1 }
  }

  function p2pView() {
    const st = p2pStats()
    if (!p2p) return { state: 'idle', link: false, peer: '', sinceMs: 0, bindIp: '', mapped: '', localPort: 0, spraySent: 0, punchOk: 0, punchFail: 0, punchRate: -1, enabled: p2pAccessOn() }
    const s = p2p.status()
    return {
      state: s.state,
      ready: !!s.ready,
      link: s.state === 'proved',
      peer: s.peer ? (s.peer.ip + ':' + s.peer.port) : '',
      sinceMs: s.sinceMs,
      lastError: s.lastError || '',
      bindIp: s.bindIp || '',
      mapped: (s.ip && s.port) ? (s.ip + ':' + s.port) : '',
      localPort: s.localPort || 0,
      spraySent: s.spraySent || 0,
      punchOk: st.punchOk,
      punchFail: st.punchFail,
      punchRate: st.punchRate,
      enabled: p2pAccessOn()
    }
  }

  function startDiscoveryResponder() {
    stopDiscoveryResponder()
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
      udpSock = sock
      sock.on('message', (buf, rinfo) => {
        try {
          const text = String(buf ? buf.toString('utf8') : '').trim()
          if (text.indexOf(DISCOVERY_MAGIC) !== 0) return
          if (!lanAccessOn()) return
          const info = safeInfo()

          let tkHash = ''
          try {
            const tk0 = String(typeof o.getToken === 'function' ? o.getToken() : '') || ''
            if (tk0 !== '') tkHash = crypto.createHash('sha256').update(tk0).digest('hex').slice(0, 16)
          } catch (e) { tkHash = '' }
          const reply = JSON.stringify({
            ok: true,
            t: 'dsh-console',
            v: 1,
            port: boundPort,
            name: info.name || '',
            nodeId: info.nodeId || '',
            host: info.host || '',
            tokenHash: tkHash
          })
          const out = Buffer.from(reply, 'utf8')
          sock.send(out, 0, out.length, rinfo.port, rinfo.address, () => { })
        } catch (e) { }
      })
      sock.on('error', (e) => {
        log('⚠ 发现应答器起不来（不影响扫码）：' + ((e && e.message) || e))
        try { sock.close() } catch (x) { }
        if (udpSock === sock) udpSock = null
      })
      sock.bind(DISCOVERY_PORT, () => {
        try { sock.setBroadcast(true) } catch (e) { }
      })
    } catch (e) {
      log('⚠ 发现应答器起不来（不影响扫码）：' + ((e && e.message) || e))
    }
  }

  function stopDiscoveryResponder() {
    const sock = udpSock
    udpSock = null
    if (!sock) return
    try { sock.close() } catch (e) { }
  }

  const remotePairOn = () => (typeof o.getRemotePair === 'function' ? o.getRemotePair() === true : false)

  const customServerOn = () => (typeof o.getCustomServer === 'function' ? o.getCustomServer() === true : false)

  const accessNow = () => {
    if (typeof o.getAccess === 'function') {
      const a = o.getAccess()
      if (a && typeof a === 'object') return { lan: a.lan !== false, remote: a.remote !== false, p2p: a.p2p !== false }
    }
    const legacy = typeof o.getMaster === 'function' ? o.getMaster() !== false : true
    return { lan: legacy, remote: legacy, p2p: legacy }
  }
  const lanAccessOn = () => accessNow().lan
  const remoteAccessOn = () => accessNow().remote

  const p2pAccessOn = () => accessNow().p2p

  const masterOn = () => {
    const a = accessNow()
    return a.lan || a.remote
  }

  const accessBlockReason = (req) => {
    if (isInternalCall(req)) return ''
    const a = accessNow()
    if (isRemoteLink(req) || isTunnelPeer(req)) return a.remote ? '' : 'remote-off'

    if (isP2pPeer(req)) return a.remote ? '' : 'remote-off'
    if (isLocalPeer(req)) return ''
    return a.lan ? '' : 'lan-off'
  }
  const accessOffText = (why) => (why === 'remote-off'
    ? '这台电脑已关闭「公网连接」，请在电脑的 DSH 控制台面板里重新打开'
    : why === 'p2p-off'
      ? '这台电脑已关闭「端到端直连」，本次走服务器中转；要打洞请在电脑的 DSH 控制台面板里重新打开'
      : '这台电脑已关闭「局域网连接」，请在电脑的 DSH 控制台面板里重新打开')

  const GUI_COOKIE_TTL_MS = 15 * 60 * 1000
  let guiCookieCache = { gport: 0, value: '', at: 0 }

  function guiLaunchToken() {
    try {
      const t = typeof o.dshLaunchToken === 'function' ? o.dshLaunchToken() : ''
      return String(t || '').trim()
    } catch (e) { return '' }
  }

  const GUI_AUTH_COOKIE = 'dsh-console-gui'
  const GUI_AUTH_COOKIE_TTL_MS = 12 * 60 * 60 * 1000

  function guiAuthCookieValue(gport) {
    let key = ''
    try { key = String(typeof o.getToken === 'function' ? o.getToken() : '') || '' } catch (e) { key = '' }
    if (key === '') return ''
    try {
      return crypto.createHmac('sha256', key).update('gui|' + String(gport)).digest('base64url')
    } catch (e) { return '' }
  }

  function setGuiAuthCookieHeader(headers, value) {
    if (value === '') return
    const line = GUI_AUTH_COOKIE + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + String(Math.floor(GUI_AUTH_COOKIE_TTL_MS / 1000))
    const cur = headers['set-cookie']
    const list = Array.isArray(cur) ? cur.slice() : (cur ? [cur] : [])
    list.push(line)
    headers['set-cookie'] = list
  }

  function hasConsoleGuiCookie(req, gport) {
    const want = guiAuthCookieValue(gport)
    if (want === '') return false
    let got = ''
    try { got = cookieValue(req && req.headers ? req.headers.cookie : '', GUI_AUTH_COOKIE) } catch (e) { got = '' }
    if (got === '' || got.length !== want.length) return false
    try {
      return crypto.timingSafeEqual(Buffer.from(got, 'utf8'), Buffer.from(want, 'utf8'))
    } catch (e) { return false }
  }

  function guiAuthKind(req, url, gport) {
    let code = ''
    try { code = String(typeof o.getToken === 'function' ? o.getToken() : '') || '' } catch (e) { code = '' }
    const launch = guiLaunchToken()
    const given = String((url && url.searchParams && url.searchParams.get('token')) || '').trim()
    const hdr = String((req && req.headers && req.headers['x-dsh-console-token']) || '').trim()
    if (launch !== '' && given !== '' && given === launch) return 'launch'
    if (code !== '' && (given === code || hdr === code)) return 'code'
    const want = guiAuthCookieValue(gport)
    if (want !== '') {
      let got = ''
      try { got = cookieValue(req && req.headers ? req.headers.cookie : '', GUI_AUTH_COOKIE) } catch (e) { got = '' }
      if (got !== '' && got === want) return 'cookie'
    }
    return ''
  }

  function guiPageToken(kind) {
    if (kind === 'launch') return guiLaunchToken()
    try { return String(typeof o.getToken === 'function' ? o.getToken() : '') || '' } catch (e) { return '' }
  }

  function guiUpstreamSearch(search) {
    if (!search || search === '?') return ''
    let params
    try { params = new URLSearchParams(search) } catch (e) { return search }
    if (!params.has('token')) return search
    params.delete('token')
    const rest = params.toString()
    return rest === '' ? '' : '?' + rest
  }

  function guiCookieCached(gport) {
    const c = guiCookieCache
    if (c.value !== '' && c.gport === gport && (Date.now() - c.at) < GUI_COOKIE_TTL_MS) return c.value
    return ''
  }

  function exchangeGuiCookie(gport) {
    return new Promise((resolve) => {
      const tok = guiLaunchToken()
      if (tok === '') { resolve(''); return }
      let done = false
      const finish = (v) => { if (done) return; done = true; resolve(v) }
      const rq = http.request({
        host: '127.0.0.1',
        port: gport,
        method: 'GET',
        path: '/?token=' + encodeURIComponent(tok),
        headers: {
          host: '127.0.0.1:' + String(gport),
          accept: 'text/html',
          'accept-encoding': 'identity',
          connection: 'close'
        }
      }, (r) => {
        const list = dshAuthCookiesOf(r.headers['set-cookie'])
        r.on('error', () => finish(''))
        r.on('end', () => {
          const v = list.length ? list[0] : ''
          if (v !== '') guiCookieCache = { gport: gport, value: v, at: Date.now() }
          finish(v)
        })
        r.resume()
      })
      rq.on('error', () => finish(''))
      rq.setTimeout(6000, () => { try { rq.destroy() } catch (e) {  } finish('') })
      rq.end()
    })
  }

  async function guiCookie(gport, force) {
    if (!force) {
      const c = guiCookieCached(gport)
      if (c !== '') return c
    }
    return await exchangeGuiCookie(gport)
  }

  const isLocalPeer = (req) => {
    if (forwardedFor(req) !== '') return false
    let ip = ''
    try { ip = req && req.socket ? String(req.socket.remoteAddress || '') : '' } catch (e) { ip = '' }
    return isLoopbackAddress(ip)
  }

  const isInternalCall = (req) => {
    let got = ''
    try { got = String(req && req.headers ? (req.headers[INTERNAL_HEADER] || '') : '') } catch (e) { got = '' }
    if (got === '' || got !== internalSecret) return false
    return isLocalPeer(req)
  }

  const isTunnelPeer = (req) => isLocalPeer(req) && !isInternalCall(req)

  const customTunnelPeer = (req) => isTunnelPeer(req) && customServerOn()

  const isP2pPeer = (req) => {
    try {
      const s = req && req.socket ? req.socket : null
      return !!(s && s._dshVia === 'p2p')
    } catch (e) { return false }
  }

  let claimFail = { n: 0, resetAt: 0 }

  let pairCode = ''
  let pairExp = 0

  let phoneLastSeen = 0

  function ensurePairCode() {
    const t = Date.now()
    if (!pairCode || t > pairExp) {
      pairCode = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
      pairExp = t + PAIR_TTL
      if (typeof o.onPairCode === 'function') o.onPairCode(pairCode, pairExp)
    }
    return pairCode
  }
  function currentPairCode() {
    if (!pairCode || Date.now() > pairExp) return ''
    return pairCode
  }
  function setPairCode(v) { pairCode = v || ''; pairExp = 0 }

  const PAIR_TICKET_TTL = Number.isFinite(Number(o.pairTicketTtlMs)) && Number(o.pairTicketTtlMs) > 0
    ? Number(o.pairTicketTtlMs)
    : 5 * 60 * 1000
  let pairTicket = ''
  let pairTicketExp = 0
  function ensurePairTicket() {
    const t = Date.now()
    if (!pairTicket || t > pairTicketExp) {
      pairTicket = 'pt_' + crypto.randomBytes(16).toString('hex')
      pairTicketExp = t + PAIR_TICKET_TTL
    }
    return pairTicket
  }
  function currentPairTicket() {
    if (!pairTicket || Date.now() > pairTicketExp) return ''
    return pairTicket
  }
  function clearPairTicket() { pairTicket = ''; pairTicketExp = 0 }

  const REMOTE_CODE_TTL = 15 * 60 * 1000
  const REMOTE_CODE_REPUBLISH_MS = 60 * 1000
  let remoteCode = ''
  let remoteExp = 0
  let remotePubAt = 0
  let remotePubErr = ''
  let remotePublishing = false

  function dropCodesForMasterOff() {
    pairCode = ''
    pairExp = 0
    remoteCode = ''
    remoteExp = 0
    if (typeof clearPairTicket === 'function') clearPairTicket()
    remotePubAt = 0
    remotePubErr = ''
    return ''
  }

  const E2E_KEY_TTL_MS = 60 * 60 * 1000
  const E2E_KEY_MAX_USES = 1000
  const e2eState = {
    enabled: false,
    key: null,
    kid: '',
    myLongPub: null,
    peerLongPub: null,
    since: 0,
    used: 0,
    lastErr: ''
  }

  function e2eOn() {
    try {
      return o.e2eEnabled !== false
    } catch (e) {
      return true
    }
  }

  function e2eReady() {
    if (!e2eOn()) return false
    if (!Buffer.isBuffer(e2eState.key) || e2eState.key.length !== E2E_KEY_LEN) return false
    const now = Date.now()
    if (e2eState.since > 0 && (now - e2eState.since) > E2E_KEY_TTL_MS) return false
    if (e2eState.used >= E2E_KEY_MAX_USES) return false
    return true
  }

  function e2eInstallKey(key, myLongPub, peerLongPub) {
    if (!Buffer.isBuffer(key) || key.length !== E2E_KEY_LEN) return false
    e2eState.key = Buffer.from(key)
    e2eState.kid = e2eKeyId(key)
    e2eState.myLongPub = Buffer.isBuffer(myLongPub) ? Buffer.from(myLongPub) : null
    e2eState.peerLongPub = Buffer.isBuffer(peerLongPub) ? Buffer.from(peerLongPub) : null
    e2eState.since = Date.now()
    e2eState.used = 0
    e2eState.lastErr = ''
    return true
  }

  function e2eClearKey(reason) {
    e2eState.key = null
    e2eState.kid = ''
    e2eState.since = 0
    e2eState.used = 0
    if (reason) e2eState.lastErr = String(reason)
  }

  function e2eOpenBody(method, path, token, body) {
    if (!e2eReady()) return null
    if (!e2eIsEnvelope(body)) return null
    try {
      const plain = e2eUnwrap(e2eState.key, method, path, token, body)
      if (!plain) {
        e2eState.lastErr = 'unwrap-failed'
        return null
      }
      const parsed = JSON.parse(plain.toString('utf8'))
      if (!parsed || typeof parsed !== 'object') {
        e2eState.lastErr = 'plain-not-object'
        return null
      }
      e2eState.used += 1
      return parsed
    } catch (e) {
      e2eState.lastErr = 'open-exception'
      return null
    }
  }

  function e2eWrapBody(method, path, token, obj) {
    if (!e2eReady()) return null
    if (e2eIsPlainPath(path)) return null
    try {
      const text = JSON.stringify(obj)
      if (typeof text !== 'string') return null
      const env = e2eWrap(e2eState.key, method, path, token, text)
      if (!env) {
        e2eState.lastErr = 'wrap-failed'
        return null
      }
      e2eState.used += 1
      return env
    } catch (e) {
      e2eState.lastErr = 'wrap-exception'
      return null
    }
  }

  function e2eStatus() {
    const on = e2eOn()
    const ready = e2eReady()
    return {
      on: on,
      ready: ready,
      version: E2E_VER,
      kid: ready ? e2eState.kid : '',
      since: ready ? e2eState.since : 0,
      used: ready ? e2eState.used : 0,
      ttlMs: E2E_KEY_TTL_MS,
      maxUses: E2E_KEY_MAX_USES,
      lastErr: e2eState.lastErr || '',

      covers: { http: ready, stream: false }
    }
  }

  const E2E_STORE_PATH = (typeof o.e2eStorePath === 'string' && o.e2eStorePath.trim() !== '')
    ? o.e2eStorePath.trim()
    : join(os.homedir(), '.dsh', 'dsh-console-e2e.json')

  function e2eLoadStore() {
    try {
      const raw = fs.readFileSync(E2E_STORE_PATH, 'utf8')
      const o = JSON.parse(raw)
      if (!o || typeof o !== 'object') return null
      if (typeof o.priv !== 'string' || o.priv === '') return null
      if (typeof o.peerPub !== 'string' || o.peerPub === '') return null
      return o
    } catch (e) { return null }
  }

  function e2eSaveStore(obj) {
    try {
      fs.mkdirSync(dirname(E2E_STORE_PATH), { recursive: true })
      const tmp = E2E_STORE_PATH + '.tmp'
      fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 })
      fs.renameSync(tmp, E2E_STORE_PATH)
      return true
    } catch (e) { return false }
  }

  function e2eRestore() {
    if (!e2eOn()) return false
    const st = e2eLoadStore()
    if (!st) return false
    try {
      const priv = Buffer.from(st.priv, 'base64')
      const peerPub = Buffer.from(st.peerPub, 'base64')
      const myPub = Buffer.from(st.myPub || '', 'base64')
      const ss = e2eShared(priv, peerPub)
      if (!ss) return false
      const key = e2eSessionKey(ss, myPub, peerPub, String(st.nodeId || ''))
      if (!key) return false
      e2eInstallKey(key, myPub, peerPub)
      return true
    } catch (e) { return false }
  }

  function e2ePairExchange(secret, nodeId, client) {
    if (!e2eOn()) return { ok: false, error: 'e2e-off' }
    if (!client || typeof client.pub !== 'string' || typeof client.tag !== 'string') {
      return { ok: false, error: 'bad-client' }
    }
    const cPub = e2eUnb64(client.pub)
    const cTag = e2eUnb64(client.tag)
    if (!cPub || cPub.length !== 32 || !cTag || cTag.length !== 32) {
      return { ok: false, error: 'bad-client' }
    }
    const ps = e2ePairSecret(String(secret || ''), String(secret || ''), String(nodeId || ''))
    if (!ps) return { ok: false, error: 'no-secret' }
    if (!e2ePubTagOk(ps, cPub, cTag)) {
      e2eState.lastErr = 'pair-tag-mismatch'
      log('[e2e] ✗ 客户端公钥标签不匹配（配对秘密对不上，可能是中间人）')
      return { ok: false, error: 'tag-mismatch' }
    }
    const mine = e2eGenKey()
    if (!mine) return { ok: false, error: 'gen-failed' }
    const myTag = e2ePubTag(ps, mine.pub)
    if (!myTag) return { ok: false, error: 'tag-failed' }
    const ss = e2eShared(mine.priv, cPub)
    if (!ss) return { ok: false, error: 'dh-failed' }
    const key = e2eSessionKey(ss, mine.pub, cPub, String(nodeId || ''))
    if (!key) return { ok: false, error: 'kdf-failed' }
    e2eInstallKey(key, mine.pub, cPub)
    const saved = e2eSaveStore({
      version: E2E_VER,
      nodeId: String(nodeId || ''),
      priv: mine.priv.toString('base64'),
      myPub: mine.pub.toString('base64'),
      peerPub: cPub.toString('base64'),
      kid: e2eKeyId(key),
      at: Date.now()
    })
    log('[e2e] ✓ 公钥交换完成 kid=' + e2eKeyId(key) + (saved ? '' : '（落盘失败，重启后需重新配对）'))
    return {
      ok: true,
      pub: e2eB64(mine.pub),
      tag: e2eB64(myTag),
      kid: e2eKeyId(key)
    }
  }

  try {
    if (e2eOn()) e2eRestore()
  } catch (e) {                      }

  function publishRemoteCode(now) {
    const c = cloudMod()
    if (!c) return
    if (typeof c.publishPairCode !== 'function') {
      remotePubErr = '当前云端版本不支持异地配对码'
      return
    }
    if (remotePublishing) return
    const code = remoteCode
    const ttlMs = Math.min(REMOTE_CODE_TTL, Math.max(60 * 1000, remoteExp - now))
    const publicUrl = publicUrlsNow()[0] || ''
    remotePublishing = true

    remotePubAt = now
    let p = null
    try {
      p = c.publishPairCode(code, publicUrl, ttlMs)
    } catch (e) {
      remotePublishing = false
      remotePubErr = String((e && e.message) || e)
      remotePubAt = 0
      return
    }
    Promise.resolve(p).then((r) => {
      if (r && r.ok === true) { remotePubErr = ''; return }
      remotePubErr = (r && typeof r.error === 'string' && r.error) ? r.error : '云端拒绝了配对码'
      if (remoteCode === code) remotePubAt = 0
    }, (e) => {
      remotePubErr = String((e && e.message) || e)
      if (remoteCode === code) remotePubAt = 0
    }).then(() => { remotePublishing = false }, () => { remotePublishing = false })
  }

  function ensureRemoteCode() {
    if (!remotePairOn() || !remoteAccessOn()) {
      remoteCode = ''
      remoteExp = 0
      remotePubAt = 0
      remotePubErr = ''
      return ''
    }
    const t = Date.now()
    if (!remoteCode || t > remoteExp) {
      remoteCode = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
      remoteExp = t + REMOTE_CODE_TTL
      remotePubAt = 0
      remotePubErr = ''
    }
    if (remotePubAt === 0 || (t - remotePubAt) >= REMOTE_CODE_REPUBLISH_MS) publishRemoteCode(t)
    return remoteCode
  }

  function currentRemoteCode() {
    if (!remotePairOn()) return ''
    if (!remoteCode) return ''
    if (Date.now() > remoteExp) return ''
    return remoteCode
  }

  function safeInfo() {

    const plan = addrPlan()
    const urls = plan.list.map((a) => 'http://' + a.address + ':' + realPort(o) + '/dsh-console')
    try {
      const info = o.getInfo() || {}
      return {
        name: info.name || '',
        nodeId: info.nodeId || '',
        host: info.host || os.hostname(),
        dshOk: !!info.dshOk,
        dshError: info.dshError || '',
        version: info.version || '',
        ports: urls,

        agentPreset: info.agentPreset || '',
        agentPresetAvailable: !!info.agentPresetAvailable,

        latestVersion: info.latestVersion || '',

        publicUrls: publicUrlsNow()
      }
    } catch (e) {

      return { name: '', nodeId: '', host: os.hostname(), dshOk: false, ports: urls,
        agentPreset: '', agentPresetAvailable: false, latestVersion: '', publicUrls: publicUrlsNow() }
    }
  }

  let localLinkAt = 0
  let remoteLinkAt = 0

  let localLinkWho = ''
  let remoteLinkWho = ''

  const liveStreams = new Map()

  function markLink(chain, secret) {
    const who = String(secret || '')
    const at = Date.now()
    if (chain === 'remote') {
      remoteLinkAt = at
      if (who !== '') remoteLinkWho = who
    } else if (chain === 'local') {
      localLinkAt = at
      if (who !== '') localLinkWho = who
    }
  }

  function clearLinkIfOwner(chain, secret) {
    const who = String(secret || '')
    if (who === '') return
    if (chain === 'remote') {
      if (remoteLinkWho === who) { remoteLinkAt = 0; remoteLinkWho = '' }
    } else if (chain === 'local') {
      if (localLinkWho === who) { localLinkAt = 0; localLinkWho = '' }
    }
  }

  function linkState(nowMs) {
    const now = Number(nowMs) || Date.now()
    const fresh = (t) => t > 0 && (now - t) < LOCAL_LINK_TTL

    return {
      localLink: fresh(localLinkAt),
      remoteLink: fresh(remoteLinkAt),
      localLinkAt: localLinkAt,
      remoteLinkAt: remoteLinkAt,
    }
  }

  function componentsNow() {
    let frpc = { ok: false, legacy: false }
    try {
      const r = frpcReady()
      frpc = { ok: r.ok === true, legacy: r.legacy === true }
    } catch (e) { frpc = { ok: false, legacy: false } }
    let ffmpegOk = false
    try { ffmpegOk = screenFfmpegReady() === true } catch (e) { ffmpegOk = false }
    let ffAuto = null
    try { ffAuto = ffmpegAutoState() } catch (e) { ffAuto = null }
    return {
      frpc: frpc,
      ffmpeg: { ok: ffmpegOk, need: isSvipLive() && !ffmpegOk, auto: ffAuto }
    }
  }

  function alignPublicUrl(u) {
    const s = (typeof u === 'string') ? u.trim() : ''
    if (s === '') return ''
    let sid = ''
    try {
      const c = cloudMod()
      const snap = (c && typeof c.snapshot === 'function') ? c.snapshot() : null
      sid = (snap && typeof snap === 'object' && typeof snap.tunnelSid === 'string') ? snap.tunnelSid.trim() : ''
    } catch (e) { sid = '' }
    if (!/^[A-Z0-9]{15}$/.test(sid)) return s
    const m = s.match(/^(https?:\/\/.+\/(?:dsh-console|dafeiyu|dsh-dafeiyu-panel)\/([A-Z0-9]{15}))$/)
    if (!m) return s
    if (m[2] === sid) return s
    return m[1].slice(0, m[1].length - 15) + sid
  }

  function tunnelNow() {
    try {
      const t = typeof o.tunnelStatus === 'function' ? o.tunnelStatus() : null
      const base = blankTunnel()
      if (!t || typeof t !== 'object') return base
      const phase = ['disabled', 'starting', 'connected', 'reconnecting', 'error'].indexOf(String(t.phase)) >= 0
        ? String(t.phase) : 'disabled'
      return {
        enabled: t.enabled === true,
        ready: t.ready === true,
        phase: phase,
        lastError: typeof t.lastError === 'string' ? t.lastError : '',
        serverAddr: typeof t.serverAddr === 'string' ? t.serverAddr : '',
        remotePort: Number(t.remotePort) || 0,
        since: Number(t.since) || 0,

        publicUrl: alignPublicUrl(typeof t.publicUrl === 'string' ? t.publicUrl : '')
      }
    } catch (e) { return blankTunnel() }
  }

  function publicUrlsNow() {
    const t = tunnelNow()
    if (t.enabled !== true || t.ready !== true || t.phase !== 'connected') return []
    const u = (typeof t.publicUrl === 'string' && t.publicUrl !== '') ? alignPublicUrl(t.publicUrl) : ''
    return (u !== '') ? [u] : []
  }

  function payView() {
    const out = { url: '', base: '', shortId: '', nodeId: '', vipExpireMs: 0, proExpireMs: 0,
      bound: false, account: '', avatar: '', accounts: [] }
    const c = cloudMod()
    if (!c) return out
    let snap = null
    try { snap = (typeof c.snapshot === 'function') ? c.snapshot() : null } catch (e) { snap = null }
    if (!snap || typeof snap !== 'object') return out
    const nodeId = String(snap.nodeId || '').trim()
    const shortId = String(snap.shortId || '').trim()
    out.nodeId = nodeId
    out.shortId = shortId
    out.vipExpireMs = Number(snap.vipExpireMs) || 0
    out.proExpireMs = Number(snap.proExpireMs) || 0

    const b = (snap.bound && typeof snap.bound === 'object') ? snap.bound : null
    out.bound = !!(b && String(b.uid || '').trim())
    out.account = b ? String(b.name || '').trim() : ''
    out.avatar = b ? String(b.avatar || '').trim() : ''
    let base = ''
    try { base = String(c.base || '').trim() } catch (e) { base = '' }
    if (!base) base = 'https://gaoshou25.cn/api/cloud'
    base = base.replace(/\/+$/, '')
    const i = base.indexOf('/api/cloud')
    const site = (i > 0) ? base.slice(0, i) : 'https://gaoshou25.cn'
    out.base = site
    const who = shortId || nodeId
    if (who) out.url = site + '/pay/?n=' + encodeURIComponent(who)

    out.accounts = payAccounts(out)
    return out
  }

  function payAccounts(main) {
    const rows = []
    const seen = Object.create(null)

    const platOf = (uid) => {
      const u = String(uid || '').trim()
      if (u === '') return ''
      return u.indexOf('apple:') === 0 ? 'ios' : 'harmony'
    }
    const add = (nodeId, shortId, account, avatar, bound, lastSeen, platform) => {
      const nid = String(nodeId || '').trim()
      const sid = String(shortId || '').trim()
      const who = sid || nid
      if (who === '') return
      const acc = String(account || '').trim()
      const av = String(avatar || '').trim()
      const pf = String(platform || '').trim()
      const hit = seen[who]
      if (hit) {
        if (hit.account === '' && acc !== '') hit.account = acc
        if (hit.avatar === '' && av !== '') hit.avatar = av
        if (!hit.platform && pf !== '') hit.platform = pf
        return
      }
      const row = { nodeId: nid, shortId: sid, account: acc, avatar: av,
        bound: bound === true, lastSeen: Number(lastSeen) || 0 }
      if (pf !== '') row.platform = pf
      seen[who] = row
      rows.push(row)
    }
    add(main.nodeId, main.shortId, main.account, main.avatar, main.bound, Date.now(), '')
    try {
      const list = deviceRoster()
      for (const d of list) {
        if (!d || typeof d !== 'object') continue

        const accUid = String(d.accountUid || '').trim()
        const accSid = String(d.accountShortId || '').trim()
        if (accUid !== '' && accSid !== '') {

          add('', accSid, d.accountName, '', true, d.lastSeen, platOf(accUid))
          continue
        }
        const uid = String(d.cloudUid || '').trim()
        if (uid === '') continue
        const pubId = String(d.pubId || d.shortId || '').trim()
        if (pubId === '') continue
        add('', pubId, d.account || d.nickName, '', true, d.lastSeen, '')
      }
    } catch (e) {  }
    return rows
  }

  function identityOf() {
    const c = cloudMod()
    if (!c || typeof c.snapshot !== 'function') return null
    try {
      const s = c.snapshot()
      if (!s || typeof s !== 'object') return null
      const b = (s.bound && typeof s.bound === 'object') ? s.bound : null
      const cloudUid = String((b && b.uid) || '').trim().slice(0, 120)
      const account = String((b && b.name) || '').trim().slice(0, 80)
      const pubId = String(s.shortId || s.pubId || '').trim().slice(0, 120)
      if (cloudUid === '' && account === '' && pubId === '') return null
      return { cloudUid, pubId, account, nickName: account }
    } catch (e) { return null }
  }

  function bindStoreIdentity() {
    try {
      const store = o.mp && o.mp.store
      if (store && typeof store.setIdentity === 'function') store.setIdentity(identityOf)
    } catch (e) {  }
  }

  function identTxt(v, max) {
    const s = String(v == null ? '' : v).trim()
    return s === '' ? '' : s.slice(0, max)
  }

  function withIdentity(row) {
    const id = identityOf()
    const out = Object.assign({}, row)
    const uid = identTxt(row && row.uid, 120)
    const cloudUid = identTxt(row && row.cloudUid, 120) || identTxt(id && id.cloudUid, 120)
    const pubId = identTxt(row && (row.pubId || row.shortId), 120) || identTxt(id && (id.pubId || id.shortId), 120)
    const account = identTxt(row && (row.account || row.nickName), 80) || identTxt(id && (id.account || id.name), 80)
    if (uid !== '') out.uid = uid
    if (cloudUid !== '') out.cloudUid = cloudUid
    if (pubId !== '') out.pubId = pubId
    if (account !== '') out.account = account
    return out
  }

  function deviceRoster() {
    try {
      const store = o.mp && o.mp.store
      if (!store || typeof store.list !== 'function') return []
      bindStoreIdentity()
      const list = store.list()
      if (!Array.isArray(list)) return []

      return list.map(withIdentity)
    } catch (e) { return [] }
  }

  function rosterCounts() {
    const devices = deviceRoster()
    return {
      devices: devices,
      deviceCount: devices.length,
      onlineCount: devices.filter((d) => d.online).length
    }
  }

  function cloudMod() {
    const c = o.cloud
    return c && typeof c === 'object' ? c : null
  }

  function wanMeterMod() {
    const m = o.wanMeter
    return m && typeof m === 'object' ? m : null
  }

  function wanLimitsOf() {
    if (typeof o.getWanLimits === 'function') {
      try {
        const w = o.getWanLimits()
        if (w && typeof w === 'object') return w
      } catch (e) {  }
    }
    return null
  }

  function givenNum(v) {
    if (v === null || v === undefined || v === '') return null
    const n = Number(v)
    return Number.isFinite(n) ? Math.floor(n) : null
  }

  function wanMeterSnap() {
    const m = wanMeterMod()
    try {
      return m && typeof m.snapshot === 'function' ? m.snapshot() : null
    } catch (e) {
      return null
    }
  }

  function wanUnlimitedNow() {
    const w = wanLimitsOf()
    if (w && w.unlimited === true) return true
    const snap = wanMeterSnap()
    return !!(snap && snap.unlimited === true)
  }

  function wanUploadMaxNow() {
    if (wanUnlimitedNow()) return 0
    const w = wanLimitsOf()
    const fromCloud = w ? givenNum(w.uploadMaxBytes) : null
    if (fromCloud !== null) return fromCloud
    const snap = wanMeterSnap()
    const fromMeter = snap ? givenNum(snap.uploadMaxBytes) : null
    if (fromMeter !== null) return fromMeter
    return FILE_WAN_MAX_BYTES
  }

  function wanLimitBpsNow() {
    if (wanUnlimitedNow()) return 0
    const w = wanLimitsOf()
    const fromCloud = w ? givenNum(w.limitBps) : null
    if (fromCloud !== null) return fromCloud
    const snap = wanMeterSnap()
    const fromMeter = snap ? givenNum(snap.limitBps) : null
    if (fromMeter !== null) return fromMeter
    return WAN_DEFAULT_LIMIT_BPS
  }

  function wanStateNow() {
    const m = wanMeterMod()
    const base = m && typeof m.snapshot === 'function'
      ? m.snapshot()
      : { month: '', bytes: 0, usedBytes: 0, quotaBytes: 0, limitBps: 0 }
    const w = wanLimitsOf()
    const unlimited = wanUnlimitedNow()
    const out = {
      month: String((w && w.month) || base.month || ''),
      bytes: Number(base.bytes) || 0,
      usedBytes: Math.max(Number(base.usedBytes) || 0, Number(base.bytes) || 0),

      quotaBytes: unlimited ? 0 : (Number(base.quotaBytes) || 0),
      limitBps: wanLimitBpsNow(),
      unlimited,
      uploadMaxBytes: wanUploadMaxNow()
    }
    if (w && Number(w.usedBytes) > out.usedBytes) out.usedBytes = Math.floor(Number(w.usedBytes))
    if (!unlimited && w) {
      const q = givenNum(w.quotaBytes)
      if (q !== null) out.quotaBytes = q
    }
    return out
  }

  function wanRecord(n) {
    const m = wanMeterMod()
    if (!m || typeof m.record !== 'function') return
    try { m.record(n) } catch (e) { log('[wan] 计量失败（忽略）：' + ((e && e.message) || e)) }
  }

  function resolveFilePath(raw) {
    const s = typeof raw === 'string' ? raw.trim() : ''
    if (!s) return null
    let p = s
    if (p.startsWith('file://')) {
      try { p = fileURLToPath(p) } catch (e) { return null }
    }
    if (!isAbsolute(p)) return null
    let fp = p
    try { fp = resolvePath(p) } catch (e) { return null }
    if (fp.indexOf('\u0000') >= 0) return null
    const st = statFileSync(fp)
    if (!st) return null
    return { path: fp, size: Number(st.size) || 0 }
  }

  function parseRangeHeader(header, size) {
    if (!header || typeof header !== 'string') return null
    const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
    if (!m) return null
    const rawA = m[1]
    const rawB = m[2]
    if (rawA === '' && rawB === '') return null
    let start
    let end
    if (rawA === '') {
      const suffix = Number(rawB)
      if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable'
      start = Math.max(0, size - suffix)
      end = size - 1
    } else {
      start = Number(rawA)
      end = rawB === '' ? size - 1 : Number(rawB)
      if (!Number.isFinite(start) || !Number.isFinite(end)) return 'unsatisfiable'
      if (start > end) return 'unsatisfiable'
    }
    if (size <= 0) return 'unsatisfiable'
    if (start >= size) return 'unsatisfiable'
    if (end >= size) end = size - 1
    return { start, end }
  }

  function cloudErr(e) {
    const s = typeof e === 'string' ? e.trim() : ''
    return s || '云端不可用'
  }

  function cloudNum(v) {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  }

  function cloudView() {
    const c = cloudMod()
    if (!c || typeof c.snapshot !== 'function') return null
    try {
      const s = c.snapshot()
      if (!s || typeof s !== 'object') return null
      return {
        shortId: typeof s.shortId === 'string' ? s.shortId : '',
        vipExpireMs: Number(s.vipExpireMs) || 0,

        proExpireMs: Number(s.proExpireMs) || 0,
        online: s.online === true
      }
    } catch (e) { return null }
  }

  function cloudTunnelSid() {
    const c = cloudMod()
    if (!c || typeof c.snapshot !== 'function') return ''
    try {
      const s = c.snapshot()
      return (s && typeof s === 'object' && typeof s.tunnelSid === 'string') ? s.tunnelSid : ''
    } catch (e) { return '' }
  }

  function isSvipLive() {
    const c = cloudMod()
    if (!c || typeof c.snapshot !== 'function') return false
    try {
      const s = c.snapshot()
      if (!s || typeof s !== 'object') return false
      const exp = Number(s.proExpireMs)
      return Number.isFinite(exp) && exp > Date.now()
    } catch (e) { return false }
  }

  function isCloudLive() {
    const c = cloudMod()
    if (!c || typeof c.snapshot !== 'function') return false
    try {
      const s = c.snapshot()
      if (!s || typeof s !== 'object') return false
      const exp = Number(s.vipExpireMs)
      return Number.isFinite(exp) && exp > Date.now()
    } catch (e) { return false }
  }

  function remotePairPaid() {
    if (!cloudMod()) return true
    return isCloudLive()
  }

  function linkSubscribed() {

    if (!cloudMod()) return undefined
    let online = false
    try {
      const s = cloudMod().snapshot()
      online = !!s && s.online === true
    } catch (e) { online = false }
    if (!online) return undefined
    return isCloudLive()
  }

  async function runUploadSink(info) {
    const sink = typeof o.uploadSink === 'function' ? o.uploadSink : defaultUploadSink
    const got = await sink(info)
    const r = got && typeof got === 'object' ? got : {}
    return {
      path: typeof r.path === 'string' ? r.path : '',
      name: typeof r.name === 'string' && r.name ? r.name : safeUploadName(info && info.name),
      bytes: Number.isFinite(Number(r.bytes)) ? Number(r.bytes) : (Number(info && info.bytes) || 0),
      notified: r.notified === true
    }
  }

  function cloudStatusBody() {
    const c = cloudMod()
    const v = cloudView()
    if (!v) return { ok: false, error: '云端不可用' }
    let bound = null
    try {
      const b = c.snapshot() && c.snapshot().bound
      bound = b && typeof b === 'object'
        ? { uid: String(b.uid || ''), name: String(b.name || ''), avatar: String(b.avatar || ''),
            ms: Number(b.ms) || 0 }
        : null
    } catch (e) { bound = null }
    const wan = wanStateNow()
    return {
      ok: true,
      shortId: v.shortId,

      pubId: v.shortId,
      vipExpireMs: v.vipExpireMs,

      proExpireMs: (v && typeof v.proExpireMs === 'number') ? v.proExpireMs : 0,
      online: v.online,
      bound,

      wan: {
        month: wan.month,
        usedBytes: wan.usedBytes,
        quotaBytes: wan.quotaBytes,
        limitBps: wan.limitBps
      },
      wanMonth: wan.month,
      wanBytes: wan.bytes,
      wanUsedBytes: wan.usedBytes,
      wanQuotaBytes: wan.quotaBytes,
      wanLimitBps: wan.limitBps
    }
  }

  function noteDevice(req) {

    let secret = ''
    try {

      let ip = ''
      try { ip = req && req.socket ? String(req.socket.remoteAddress || '') : '' } catch (e2) { ip = '' }
      try { secret = cookieValue(req.headers.cookie) } catch (e3) { secret = '' }

      const remoteNow = isRemoteLink(req) || isP2pPeer(req)
      const chain = remoteNow ? 'remote' : (isPeerDeviceAddress(ip) ? 'local' : '')

      if (chain !== '') {

        if (secret !== '') {
          const prev = (chain === 'remote')
            ? (localLinkWho === secret ? 'local' : '')
            : (remoteLinkWho === secret ? 'remote' : '')
          if (prev !== '') clearLinkIfOwner(prev, secret)
        }
        markLink(chain, secret)
      }
      if (typeof o.onRequestLink === 'function') o.onRequestLink(req)
    } catch (e) {}
    try {
      if (secret === '') return
      const store = o.mp && o.mp.store

      if (store && typeof store.touch === 'function') store.touch(secret, identityOf())
    } catch (e) {}
  }

  function noteStreamLink(req, mode) {
    try {
      const secret = cookieValue(req && req.headers ? req.headers.cookie : '')
      if (secret === '') return
      let ip = ''
      try { ip = req && req.socket ? String(req.socket.remoteAddress || '') : '' } catch (e2) { ip = '' }
      const chain = (isRemoteLink(req) || isP2pPeer(req)) ? 'remote' : (isPeerDeviceAddress(ip) ? 'local' : '')
      if (chain === '') return
      const key = secret + '|' + chain
      if (mode === 'close') {
        const n = (liveStreams.get(key) || 0) - 1
        if (n > 0) { liveStreams.set(key, n); return }
        liveStreams.delete(key)

        return
      }
      noteDevice(req)
      phoneLastSeen = Date.now()

      if (mode === 'open') liveStreams.set(key, (liveStreams.get(key) || 0) + 1)
    } catch (e) {  }
  }

  async function panelData(withQr) {
    const info = safeInfo()
    const token = o.getToken()
    const base = pickBase(o, info)

    const code = masterOn() ? ensurePairCode() : dropCodesForMasterOff()

    const now = Date.now()
    const roster = rosterCounts()
    const phoneFresh = phoneLastSeen > 0 && (now - phoneLastSeen) < PHONE_TTL

    const deviceFresh = roster.devices.some(
      (d) => (now - (Number(d.lastSeen) || 0)) < DEVICE_ONLINE_TTL
    )

    const cloud = publicUrlsNow().join(',')
    const out = {
      ok: true,
      name: info.name || info.host,
      host: info.host,
      dshOk: info.dshOk,
      dshError: info.dshError,
      port: realPort(o),
      base: base,
      token: token,
      code: code,
      codeLeftMs: Math.max(0, pairExp - Date.now()),
      ports: info.ports,

      addr: (() => {
        const plan = addrPlan()
        return {
          preferred: plan.preferred,
          preferredAlive: plan.preferredAlive,
          recent: plan.recent,
          mode: plan.mode
        }
      })(),
      phoneLastSeen: phoneLastSeen,
      phoneOnline: phoneFresh || deviceFresh,
      payload: pairPayload({ base, bases: info.ports, ticket: masterOn() ? ensurePairTicket() : '', name: info.name || info.host, node: info.nodeId, cloud })
    }

    out.webUrl = ''

    out.master = masterOn()

    out.access = accessNow()

    out.version = info.version || ''
    out.latestVersion = info.latestVersion || ''
    out.updateState = typeof o.getUpdateState === 'function' ? o.getUpdateState() : null
    out.streamSettings = streamSettingsView()

    out.devices = roster.devices
    out.deviceCount = roster.deviceCount
    out.onlineCount = roster.onlineCount

    out.tunnel = tunnelNow()

    out.components = componentsNow()
    out.publicUrls = publicUrlsNow()

    out.cloud = cloud

    out.pay = payView()

    try {
      const snapNow = (cloudMod() && typeof cloudMod().snapshot === 'function') ? cloudMod().snapshot() : null
      const cidFull = String((snapNow && snapNow.nodeId) || '').trim()
      const cidTail = cidFull.slice(-12).toUpperCase()
      out.computerId = cidFull === '' ? '' : ('PC-' + (cidTail.match(/.{1,4}/g) || []).join('-'))
      out.computerIdFull = cidFull
    } catch (e) {
      out.computerId = ''
      out.computerIdFull = ''
    }

    out.remotePair = remoteAccessOn() && remotePairOn()

    const rpCode = remoteAccessOn() ? ensureRemoteCode() : ''
    out.remotePairCode = rpCode

    out.remotePairCodeLeftMs = rpCode ? Math.max(0, remoteExp - Date.now()) : 0
    out.remotePairCodeErr = rpCode ? remotePubErr : ''

    const link = linkState(now)
    out.localLink = link.localLink
    out.remoteLink = link.remoteLink
    out.localLinkAt = link.localLinkAt
    out.remoteLinkAt = link.remoteLinkAt

    out.p2p = p2pView()

    const sub = linkSubscribed()
    if (typeof sub === 'boolean') out.linkSubscribed = sub

    out.customServer = customServerOn()
    if (withQr) {

      out.firewall = firewallNow()
      out.qrDataUrl = await qrDataUrl(out.payload, { width: 360 })
    }
    return out
  }

  const peerCensus = new Map()
  function peerKindOf(req) {
    let ip = ''
    try { ip = req && req.socket ? String(req.socket.remoteAddress || '') : '' } catch (e) { ip = '' }
    const xff = forwardedFor(req) !== ''
    if (isInternalCall(req)) return { kind: 'internal', ip: ip }

    if (isP2pPeer(req)) return { kind: 'p2p', ip: ip }
    if (xff) return { kind: 'wan-xff', ip: ip }
    if (isLoopbackAddress(ip)) return { kind: 'tunnel-loopback', ip: ip }
    if (isPeerDeviceAddress(ip)) return { kind: 'lan-rfc1918', ip: ip }
    return { kind: 'lan-nonrfc1918', ip: ip }
  }
  function notePeerCensus(req, where) {
    try {
      const k = peerKindOf(req)
      if (k.kind !== 'lan-nonrfc1918') return
      const one = peerCensus.get(k.ip)
      if (!one) {

        if (peerCensus.size >= 200) return
        peerCensus.set(k.ip, { n: 1, first: Date.now() })
        log('[census] 非 RFC1918 来源按局域网放行 ip=' + k.ip + ' 首发入口=' + where +
            '（疑似绕过公网服务的入口；仅供普查，判定未改）')
        return
      }
      one.n += 1
      if (one.n % 500 === 0) {
        log('[census] 非 RFC1918 来源 ' + k.ip + ' 累计 ' + one.n + ' 发（' + where + '）')
      }
    } catch (e) { }
  }

  const handler = async (req, res) => {
    const url = new URL(req.url || '/', 'http://x')

    const m = url.pathname.match(/^\/(?:dsh-console|dafeiyu|dsh-dafeiyu-panel)(?:\/([A-Z0-9]{15}))?/)
    const seg = (m && m[1]) ? m[1] : ''
    if (seg) {
      const cv = cloudView()
      const mine = (cv && typeof cv.shortId === 'string') ? cv.shortId : ''

      const tSid = cloudTunnelSid()
      if (seg !== mine && (tSid === '' || seg !== tSid)) {
        return sendJson(res, 404, { ok: false, error: '短号 ' + seg + ' 不是这台机器' })
      }
    }
    const p = url.pathname.replace(/^\/(?:dsh-console|dafeiyu|dsh-dafeiyu-panel)(?:\/[A-Z0-9]{15})?/, '') || '/'
    notePeerCensus(req, 'http:' + p)

    {
      const blocked = accessBlockReason(req)
      if (blocked !== '') {
        log('[access] ' + blocked + '，拒绝外部接入 ' + p)
        return sendJson(res, 403, { ok: false, error: accessOffText(blocked), reason: blocked })
      }
    }

    if (p === '/gui' || p.startsWith('/gui/')) {
      const rest = p.slice(4) || '/'
      const gport = Number(o.webGuiPort && o.webGuiPort()) || 0
      if (!(gport > 0)) return sendJson(res, 503, { ok: false, error: '桌面 Web GUI 未就绪' })
      const mainDocument = rest === '/' || rest === '/index.html'
      const guiPrefix = ((m && m[0]) || '') + '/gui'

      const cookieBase = stripDshAuthCookies(req.headers.cookie)
      const replayable = req.method === 'GET' || req.method === 'HEAD'

      const guiAuth = guiAuthKind(req, url, gport)
      if (guiAuth === '') {
        const from = forwardedFor(req) || (req.socket && req.socket.remoteAddress) || '?'
        log('[gui] 拒绝未授权访问 ' + p + '（无 launch token / 访问码 / 会话 cookie） from ' + String(from))
        res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        res.end('未授权访问：请从桌面 App 打开「桌面完整视图」，或在控制台面板里填入访问码。\ndsh web authentication required; reopen the URL printed by dsh web.')
        return
      }
      if (mainDocument) log('[gui] 放行 ' + p + ' (' + guiAuth + ')')
      const guiAuthCookie = guiAuthCookieValue(gport)
      const pageToken = guiPageToken(guiAuth)

      const attempt = (authCookie) => new Promise((resolve) => {
        let settled = false
        const finish = (v) => { if (settled) return; settled = true; resolve(v || { done: true }) }
        const h = Object.assign({}, req.headers)
        h.host = '127.0.0.1:' + String(gport)
        delete h.origin
        delete h.referer
        if (mainDocument) h['accept-encoding'] = 'identity'
        const merged = (authCookie !== '' && cookieBase !== '')
          ? (cookieBase + '; ' + authCookie)
          : (authCookie !== '' ? authCookie : cookieBase)
        if (merged !== '') h.cookie = merged
        else delete h.cookie

        const up = http.request({ host: '127.0.0.1', port: gport, method: req.method, path: rest + guiUpstreamSearch(url.search), headers: h }, (r) => {
          const status = r.statusCode || 502
          if (status === 401 && replayable) {
            r.resume()
            r.on('end', () => finish({ retry: true }))
            r.on('error', () => finish({ retry: true }))
            return
          }
          const contentType = String(r.headers['content-type'] || '')
          const outHeaders = Object.assign({}, r.headers)

          const sc = outHeaders['set-cookie']
          if (sc) {
            const keep = (Array.isArray(sc) ? sc : [sc]).filter((one) => !DSH_AUTH_COOKIE_RE.test(String(one).trim()))
            if (keep.length) outHeaders['set-cookie'] = keep
            else delete outHeaders['set-cookie']
          }
          if (mainDocument) setGuiAuthCookieHeader(outHeaders, guiAuthCookie)
          if (!mainDocument || status < 200 || status >= 300 || contentType.toLowerCase().indexOf('text/html') < 0) {
            res.writeHead(status, outHeaders)
            r.on('end', () => finish({ done: true }))
            r.on('error', () => { try { res.destroy() } catch (e) {  } finish({ done: true }) })

            safePipe(r, res)
            return
          }
          const chunks = []
          r.on('data', (chunk) => { chunks.push(chunk) })
          r.on('end', () => {
            const raw = Buffer.concat(chunks)
            setGuiAuthCookieHeader(outHeaders, guiAuthCookie)
            const injected = injectGuiPrefixHtml(raw, r.headers['content-encoding'], guiPrefix, pageToken)
            if (!injected) {
              res.writeHead(status, outHeaders)
              res.end(raw)
              finish({ done: true })
              return
            }
            delete outHeaders['content-encoding']
            delete outHeaders.etag
            delete outHeaders['content-md5']
            delete outHeaders['transfer-encoding']
            outHeaders['content-length'] = String(injected.length)
            outHeaders['cache-control'] = 'no-store'
            res.writeHead(status, outHeaders)
            res.end(injected)
            finish({ done: true })
          })
          r.on('error', () => { try { res.destroy() } catch (e) {  } finish({ done: true }) })
        })
        up.on('error', () => {

          if (!settled) failOrDestroy(res, 502, { ok: false, error: '桌面 GUI 不通' })
          finish({ done: true })
        })
        if (replayable) up.end()
        else req.pipe(up)
      })

      const ck = await guiCookie(gport, false)
      const r1 = await attempt(ck)
      if (r1 && r1.retry) {

        const ck2 = await guiCookie(gport, true)
        const r2 = ck2 !== '' ? await attempt(ck2) : { retry: true }
        if (r2 && r2.retry) {

          res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
          res.end('dsh web authentication required; reopen the URL printed by dsh web.')
        }
      }
      return
    }

    const gport1 = Number(o.webGuiPort && o.webGuiPort()) || 0
    if (isHostRootPath(p) && (hasDshAuthCookie(req) || hasConsoleGuiCookie(req, gport1))) {
      if (!(gport1 > 0)) return sendJson(res, 503, { ok: false, error: '桌面 Web GUI 未就绪' })

      const baseCk1 = stripDshAuthCookies(req.headers.cookie)
      const replay1 = req.method === 'GET' || req.method === 'HEAD'

      const send1 = (authCookie) => new Promise((resolve) => {
        let settled = false
        const finish1 = (v) => { if (settled) return; settled = true; resolve(v || { done: true }) }
        const h1 = Object.assign({}, req.headers)
        h1.host = '127.0.0.1:' + String(gport1)
        delete h1.origin
        delete h1.referer
        if (authCookie !== '') {

          h1.cookie = baseCk1 === '' ? authCookie : baseCk1 + '; ' + authCookie
        }
        const up1 = http.request({ host: '127.0.0.1', port: gport1, method: req.method, path: p + (url.search || ''), headers: h1 }, (r) => {
          const st1 = r.statusCode || 502
          if (st1 === 401 && replay1) {
            r.resume()
            r.on('end', () => finish1({ retry: true }))
            r.on('error', () => finish1({ retry: true }))
            return
          }

          if (st1 >= 400) {
            log('[host-root] ' + p + ' → ' + String(st1) + ' cookie=' + (h1.cookie ? 'yes' : 'no'))
          }
          res.writeHead(st1, r.headers)

          safePipe(r, res)
          r.on('end', () => finish1({ done: true }))
          r.on('error', () => finish1({ done: true }))
        })
        up1.on('error', () => {

          if (!settled) failOrDestroy(res, 502, { ok: false, error: '宿主不通' })
          finish1({ done: true })
        })
        if (replay1) up1.end()
        else req.pipe(up1)
      })

      const ck1 = hasDshAuthCookie(req) ? '' : await guiCookie(gport1, false)
      const a1 = await send1(ck1)
      if (a1 && a1.retry) {

        const ck2 = await guiCookie(gport1, true)
        const a2 = ck2 !== '' ? await send1(ck2) : { retry: true }
        if (a2 && a2.retry) {
          res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
          res.end('dsh host authentication required; reopen the URL printed by dsh web.')
        }
      }
      return
    }

    if (o.mp && typeof o.mp.branch === 'function') {

      const pathname = p
      try {
        if (await o.mp.branch(req, res, pathname)) return
      } catch (e) {
        log('[mp] 分支出错: ' + ((e && e.message) || e))
        try { sendJson(res, 500, { ok: false, error: 'mp 内部错误' }) } catch (x) {  }
        return
      }
    }

    if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); res.end(); return }

    const clientE2e = String(req.headers['x-dsh-e2e'] || '').trim() === '1'
    if (clientE2e && e2eReady() && !e2eIsPlainPath(p)) {
      const e2eMethod = String(req.method || 'GET').toUpperCase()
      const e2eToken = tokenOf(req, url)

      req.__e2eCtx = {
        on: true,
        method: e2eMethod,
        path: p,
        token: e2eToken,
        open: (body) => e2eOpenBody(e2eMethod, p, e2eToken, body)
      }

      res.__e2eCtx = {
        wrap: (obj) => e2eWrapBody(e2eMethod, p, e2eToken, obj)
      }
    }

    if ((isRemoteLink(req) || isTunnelPeer(req) || isP2pPeer(req)) && PUB_BLOCKED.has(p)) {

      if (!(remotePairOn() && REMOTE_PAIR_ALLOWED.has(p))) {

        return sendJson(res, 403, { ok: false, error: '配对与取码仅限局域网内使用', reason: 'remote-pair-off' })
      }

      if (!customTunnelPeer(req) && !remotePairPaid()) {

        return sendJson(res, 403, { ok: false, error: '异地配对需要先开通公网访问服务', reason: 'need-vip' })
      }
    }

    const gateOff = ['off', '0', 'false'].indexOf(
      String((process.env && process.env.DSH_CLOUD_GATE) || '').trim().toLowerCase()
    ) >= 0
    if (!gateOff && o.cloud && isRemoteLink(req) && CLOUD_GATED.has(p) && !isCloudLive()) {
      return sendJson(res, 403, {
        ok: false,
        error: '公网服务未开通或已过期，请在 App 设置页用兑换码续期'
      })
    }

    if (p === '/web') {
      return sendJson(res, 403, { ok: false, error: 'Web 控制台已关闭' })
    }

    if (p === '/pet') {
      return sendJson(res, 403, { ok: false, error: 'Web 控制台已关闭' })
    }

    if (p === '/claim' && req.method === 'POST') {
      const body = await readBody(req)
      const code = String(body.code || '').trim()

      log('[claim] 收到配对码请求 ' + req.socket.remoteAddress +
          ' 输入=' + (code ? code.slice(0, 2) + '****' : '(空)') +
          ' 当前有效码=' + (currentPairCode() ? '存在(剩' + Math.max(0, Math.round((pairExp - Date.now()) / 1000)) + 's)' : '无(空或已过期)'))

      const remoteClaim = isRemoteLink(req) || isTunnelPeer(req) || isP2pPeer(req)
      const noteClaimFail = () => {
        if (!remoteClaim) return
        const t = Date.now()
        if (!(claimFail.resetAt > t)) claimFail = { n: 0, resetAt: t + CLAIM_FAIL_WINDOW }
        claimFail.n += 1
      }
      if (remoteClaim && claimFail.resetAt > Date.now() && claimFail.n >= CLAIM_FAIL_MAX) {
        log('[claim] ✗ 公网来源错码次数超限（' + claimFail.n + ' 次），拒绝到窗口结束')

        return sendJson(res, 429, { ok: false, error: '尝试次数过多，请稍后再试', reason: 'too-many' })
      }
      if (!/^\d{6}$/.test(code)) {
        log('[claim] ✗ 不是 6 位数字')
        noteClaimFail()

        return sendJson(res, 400, { ok: false, error: '配对码是 6 位数字', reason: 'bad-format' })
      }

      const localCodeNow = currentPairCode()
      const rpCodeNow = currentRemoteCode()
      const isLocalHit = localCodeNow !== '' && code === localCodeNow
      const isRemoteHit = rpCodeNow !== '' && code === rpCodeNow
      if (!isLocalHit && !isRemoteHit) {
        log('[claim] ✗ 码不对或已过期（用户输入前两位 ' + code.slice(0, 2) + '**，' +
            '局域网码=' + (localCodeNow ? '有' : '无') + ' 异地码=' + (rpCodeNow ? '有' : '无') + '）')
        noteClaimFail()

        return sendJson(res, 403, { ok: false, error: '配对码不对或已过期', reason: 'code-mismatch' })
      }
      claimFail = { n: 0, resetAt: 0 }
      if (isLocalHit) setPairCode('')

      if (isRemoteHit) {
        remoteCode = ''
        remoteExp = 0
        remotePubAt = 0
        remotePubErr = ''
      }
      phoneLastSeen = Date.now()

      notePeerAddr(req)

      try {
        const mpx0 = o.mp || {}

        const about0 = aboutOf(req, body)
        if (mpx0.store && typeof mpx0.store.unrevoke === 'function') {
          mpx0.store.unrevoke({ uid: String(about0.uid || ''), deviceId: '' })
          log('[claim] 已按 uid 解黑（重新配对 = 重新授权）')
        }
      } catch (e) {  }

      const hitLabel = (isLocalHit && isRemoteHit)
        ? '局域网码+异地码'
        : (isRemoteHit ? '异地码' : '局域网码')
      log('[claim] ✓ 配对成功（' + hitLabel + '），' +
          (isRemoteHit ? '异地码已核销' : '码已核销'))
      const d = await panelData(false)

      const e2eOut = e2ePairExchange(
        code,
        String((d && d.nodeId) || ''),
        (body.e2ePub && body.e2eTag)
          ? { pub: String(body.e2ePub), tag: String(body.e2eTag) }
          : null
      )
      return sendJson(res, 200, {
        ok: true, token: d.token, base: d.base, name: d.name,

        c: d.cloud,
        note: '配对成功。这个码已作废。',
        e2e: (e2eOut && e2eOut.ok === true)
          ? { pub: e2eOut.pub, tag: e2eOut.tag, kid: e2eOut.kid }
          : null
      })
    }

    if (p === '/pair/ticket' && req.method === 'POST') {
      const body = await readBody(req)
      const ticket = String(body.ticket || '').trim()

      log('[pair/ticket] 收到票据请求 ' + req.socket.remoteAddress +
          ' 带票=' + (ticket ? '是' : '否(空)') +
          ' 当前有效票=' + (currentPairTicket() ? '存在(剩' + Math.max(0, Math.round((pairTicketExp - Date.now()) / 1000)) + 's)' : '无(空或已过期)'))
      if (!/^pt_[0-9a-f]{32}$/.test(ticket) || ticket !== currentPairTicket()) {
        log('[pair/ticket] ✗ 票无效或已过期')
        return sendJson(res, 403, { ok: false, error: '配对票据无效或已过期' })
      }
      clearPairTicket()
      phoneLastSeen = Date.now()
      notePeerAddr(req)

      try {
        const mpx0 = o.mp || {}

        const about0 = aboutOf(req, body)
        if (mpx0.store && typeof mpx0.store.unrevoke === 'function') {
          mpx0.store.unrevoke({ uid: String(about0.uid || ''), deviceId: '' })
          log('[pair/ticket] 已按 uid 解黑（重新扫码 = 重新授权）')
        }
      } catch (e) {  }
      log('[pair/ticket] ✓ 票据换取访问码成功，票已作废')
      const d = await panelData(false)

      const e2eOutT = e2ePairExchange(
        ticket,
        String((d && d.nodeId) || ''),
        (body.e2ePub && body.e2eTag)
          ? { pub: String(body.e2ePub), tag: String(body.e2eTag) }
          : null
      )
      return sendJson(res, 200, {
        ok: true, token: d.token, base: d.base, name: d.name,

        c: d.cloud,
        e2e: (e2eOutT && e2eOutT.ok === true)
          ? { pub: e2eOutT.pub, tag: e2eOutT.tag, kid: e2eOutT.kid }
          : null
      })
    }

    const codeFaceAllowed = () => isInternalCall(req)

    if (p === '/qr') {
      if (!codeFaceAllowed()) {
        log('[qr] 拒绝取码：来源不是插件自己的内部调用（局域网设备与隧道一律不给）')
        return sendJson(res, 403, { ok: false, error: '配对与取码仅限局域网内使用', reason: 'remote-pair-off' })
      }
      const dataUrl = await qrDataUrl((await panelData(false)).payload, { width: 360 })
      if (!dataUrl) return sendJson(res, 500, { ok: false, error: '二维码生成失败' })
      const buf = Buffer.from(String(dataUrl).split(',')[1] || '', 'base64')
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': buf.length,
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
      })
      return res.end(buf)
    }

    if (p === '/newcode') {
      if (!codeFaceAllowed()) {
        log('[newcode] 拒绝换码：来源不是插件自己的内部调用（局域网设备与隧道一律不给）')
        return sendJson(res, 403, { ok: false, error: '配对与取码仅限局域网内使用', reason: 'remote-pair-off' })
      }
      setPairCode('')
      clearPairTicket()
      const d = await panelData(true)
      return sendJson(res, 200, { ok: true, code: d.code, payload: d.payload, qrDataUrl: d.qrDataUrl })
    }

    const isSegReq = /^\/screen\/seg\d{1,8}\.ts$/.test(p)
    if (!isSegReq && tokenOf(req, url) !== o.getToken()) {
      return sendJson(res, 401, { ok: false, error: '访问码不对' })
    }

    notePeerAddr(req)

    {

      const gateEnv = String(process.env.DSH_DEVICE_GATE || '').trim().toLowerCase()
      const deviceGateOn = (gateEnv === 'on' || gateEnv === '1' || gateEnv === 'true')
      const deviceGateOff = !deviceGateOn

      const isCloudOp = (p === '/cloud/status' || p === '/cloud/bind' || p === '/cloud/redeem')
      if (!deviceGateOff && !isCloudOp) {
        try {
          const devSecret = cookieValue(req.headers.cookie)
          const devStore = o.mp && o.mp.store
          if (devSecret !== '' && devStore && typeof devStore.isRevoked === 'function') {

            if (devStore.isRevoked({ secret: devSecret, uid: '', deviceId: '' })) {
              log('[device-gate] 已撤销设备被拦：' + p)
              return sendJson(res, 403, { ok: false, error: 'device-revoked' })
            }
          }
        } catch (e) {

        }
      }
    }

    try {

      if (p === '/balance.json') {
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
        if (typeof o.getAccountBalance !== 'function') {
          return sendJson(res, 503, { ok: false, code: 'BALANCE_UNAVAILABLE', error: '电脑端插件尚未提供账号余额' })
        }
        const payload = await o.getAccountBalance()
        return sendJson(res, 200, payload || { ok: false, code: 'ACCOUNT_ERROR', error: '账号余额读取失败' })
      }

      if (p === '/p2p/offer' && req.method === 'GET') {
        phoneLastSeen = Date.now()
        noteDevice(req)
        if (!remoteAccessOn()) {
          return sendJson(res, 403, { ok: false, error: accessOffText('remote-off'), reason: 'remote-off' })
        }

        if (!p2pAccessOn()) {
          return sendJson(res, 403, { ok: false, error: accessOffText('p2p-off'), reason: 'p2p-off' })
        }
        const link = await ensureP2p()
        let off = null

        try { off = await link.offer() } catch (e) { off = { ok: false, error: (e && e.message) || String(e) } }
        log('[p2p] 下发 offer ' + (off && off.ok ? ('mapped=' + off.ip + ':' + off.port) : ('失败 ' + ((off && off.error) || ''))))
        return sendJson(res, 200, Object.assign({ ok: true }, off || {}, { p2p: p2pView() }))
      }

      if (p === '/p2p/punch' && req.method === 'POST') {
        phoneLastSeen = Date.now()
        noteDevice(req)
        if (!remoteAccessOn()) {
          return sendJson(res, 403, { ok: false, error: accessOffText('remote-off'), reason: 'remote-off' })
        }
        if (!p2pAccessOn()) {
          return sendJson(res, 403, { ok: false, error: accessOffText('p2p-off'), reason: 'p2p-off' })
        }
        const body = await readBody(req, 4096) || {}
        const ip = String(body.ip || '').trim()
        if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
          return sendJson(res, 400, { ok: false, error: '缺少手机公网 IP' })
        }
        const link = await ensureP2p()
        const started = link.punch(ip)
        return sendJson(res, 200, { ok: true, started: started === true, p2p: p2pView() })
      }

      if (p === '/p2p/status' && req.method === 'GET') {
        phoneLastSeen = Date.now()
        noteDevice(req)
        return sendJson(res, 200, { ok: true, p2p: p2pView() })
      }

      if (p === '/addr' && req.method === 'POST') {
        const body = await readBody(req, 4096) || {}
        const want = String(body.ip || '').trim()
        const list = lanAddresses()
        const clear = want === '' || want === 'auto'
        const hit = clear ? null : list.find((a) => normalizeAddrIp(a.address) === normalizeAddrIp(want))
        if (!clear && !hit) {
          return sendJson(res, 400, { ok: false, error: '这个 IP 不是本机当前的局域网地址' })
        }
        const saved = addrStore.setPreferred(clear ? '' : normalizeAddrIp(hit.address))
        log('[addr] 默认地址设为 ' + (clear ? '(自动)' : hit.address) + (saved ? '' : '（写盘失败，本次生效）'))
        return sendJson(res, 200, await panelData(false))
      }

      if (p === '/icons') {
        const force = url.searchParams.get('force') === '1'
        const r = iconsPayload(force)
        return sendJson(res, 200, { ok: r.ok === true, icons: r.icons, count: r.count, error: r.error || '', source: r.source || '', stamp: r.stamp || '', tried: r.tried || [] })
      }

      if (p === '/info') {
        phoneLastSeen = Date.now()
        noteDevice(req)
        notePeerAddr(req)

        const roster = rosterCounts()

        const subFlag = linkSubscribed()
        const linkExtra = Object.assign(
          req.method === 'GET' && url.searchParams.get('hostStats') === '1' ? { hostStats: await hostStats() } : {},
          typeof subFlag === 'boolean' ? { linkSubscribed: subFlag } : {},
          { customServer: customServerOn() },

          { p2p: p2pView() }
        )

        const rpCode = ensureRemoteCode()
        const rpLeft = rpCode ? Math.max(0, remoteExp - Date.now()) : 0
        const rpErr = rpCode ? remotePubErr : ''

        return sendJson(res, 200, Object.assign({ ok: true }, safeInfo(), {
          devices: roster.devices,
          deviceCount: roster.deviceCount,
          onlineCount: roster.onlineCount,
          tunnel: tunnelNow(),

          components: componentsNow(),
          publicUrls: publicUrlsNow(),

          ...linkState(),

          cloud: cloudView(),

          caps: { e2e: e2eOn() ? 1 : 0, e2eReady: e2eReady() ? 1 : 0, e2eVersion: E2E_VER },

          remotePairCode: rpCode,
          remotePairCodeLeftMs: rpLeft,
          remotePairCodeErr: rpErr
        }, linkExtra))
      }

      if (p === '/cloud/status' && req.method === 'GET') {
        phoneLastSeen = Date.now()
        noteDevice(req)
        const c = cloudMod()
        if (!c || typeof c.snapshot !== 'function') {
          return sendJson(res, 503, { ok: false, error: '云端不可用' })
        }
        return sendJson(res, 200, cloudStatusBody())
      }
      if (p === '/cloud/bind' && req.method === 'POST') {
        const c = cloudMod()
        if (!c || typeof c.bind !== 'function') {
          return sendJson(res, 503, { ok: false, error: '云端不可用' })
        }
        phoneLastSeen = Date.now()
        noteDevice(req)

        let body = {}
        try { body = await readBody(req, 64 * 1024) || {} } catch (e) { body = {} }
        let out = null
        try {
          out = await c.bind({ uid: body.uid, name: body.name, avatar: body.avatar })
        } catch (e) { out = null }
        if (!out || typeof out !== 'object' || out.ok !== true) {
          return sendJson(res, 200, { ok: false, error: cloudErr(out && out.error) })
        }
        return sendJson(res, 200, {
          ok: true,
          shortId: typeof out.shortId === 'string' ? out.shortId : '',
          vipExpireMs: cloudNum(out.vipExpireMs)
        })
      }
      if (p === '/cloud/redeem' && req.method === 'POST') {
        const c = cloudMod()
        if (!c || typeof c.redeem !== 'function') {
          return sendJson(res, 503, { ok: false, error: '云端不可用' })
        }
        phoneLastSeen = Date.now()
        noteDevice(req)
        let body = {}
        try { body = await readBody(req, 16 * 1024) || {} } catch (e) { body = {} }
        const code = typeof body.code === 'string' ? body.code.trim() : ''
        let out = null
        try { out = await c.redeem(code) } catch (e) { out = null }
        if (!out || typeof out !== 'object' || out.ok !== true) {

          return sendJson(res, 200, { ok: false, error: cloudErr(out && out.error) })
        }
        return sendJson(res, 200, {
          ok: true,
          addedDays: cloudNum(out.addedDays),
          vipExpireMs: cloudNum(out.vipExpireMs),
          shortId: typeof out.shortId === 'string' ? out.shortId : ''
        })
      }

      if (p === '/mp-cookie') {
        phoneLastSeen = Date.now()
        noteDevice(req)
        const mpx = o.mp || {}

        let mpBody = {}
        if (req.method === 'POST') {
          try { mpBody = await readBody(req, 16 * 1024) || {} } catch (e) { mpBody = {} }
        }
        const about = aboutOf(req, mpBody)

        const revokeEnv = String(process.env.DSH_DEVICE_GATE || '').trim().toLowerCase()
        const revokeGateOn = (revokeEnv === 'on' || revokeEnv === '1' || revokeEnv === 'true')
        if (revokeGateOn && mpx.store && typeof mpx.store.isRevoked === 'function') {
          let phoneSecret = ''
          try { phoneSecret = cookieValue(req.headers.cookie) } catch (e) { phoneSecret = '' }
          if (mpx.store.isRevoked({ secret: phoneSecret, uid: about.uid, deviceId: '' })) {
            return sendJson(res, 403, { ok: false, error: 'device-revoked' })
          }
        }
        let cookie = ''
        if (typeof mpx.issueDevice === 'function') {
          cookie = mpx.issueDevice(about)
        } else if (typeof mpx.issueForCode === 'function') {
          cookie = mpx.issueForCode(currentPairCode(), about)
        } else {
          return sendJson(res, 501, { ok: false, error: 'mp 未启用' })
        }
        if (!cookie) { return sendJson(res, 409, { ok: false, error: '签发失败，请重启 DSH 后重试' }) }
        return sendJson(res, 200, { ok: true, cookie })
      }
      if (p === '/sessions') {
        phoneLastSeen = Date.now()
        noteDevice(req)

      const list = await o.listSessions({ includeSub: url.searchParams.get('sub') === '1' })

        let workspaces = null
        try { workspaces = (typeof o.listWorkspaces === 'function') ? await o.listWorkspaces() : null } catch (e) { workspaces = null }
        if (workspaces) return sendJson(res, 200, { ok: true, count: list.length, sessions: list, workspaces: workspaces })
        return sendJson(res, 200, { ok: true, count: list.length, sessions: list })
      }

      if (p === '/attachment' && req.method === 'GET') {
        const id = String(url.searchParams.get('id') || '').trim()
        if (!id) return sendJson(res, 404, { ok: false, error: 'no-such-attachment' })
        phoneLastSeen = Date.now()
        noteDevice(req)
        let got = null
        try {
          got = typeof o.attachmentOf === 'function' ? await o.attachmentOf(id) : null
        } catch (e) {
          log('[attachment] 读附件出错 ' + id + ': ' + ((e && e.message) || e))
          got = null
        }
        if (!got || !got.data) return sendJson(res, 404, { ok: false, error: 'no-such-attachment' })
        const buf = Buffer.isBuffer(got.data) ? got.data : Buffer.from(got.data)
        if (!buf.length) return sendJson(res, 404, { ok: false, error: 'no-such-attachment' })

        const wan = isRemoteLink(req)
        const wanState = wan ? wanStateNow() : null

        if (wan && wanState && wanState.quotaBytes > 0 && wanState.usedBytes + buf.length > wanState.quotaBytes) {
          return sendJson(res, 429, {
            ok: false,
            error: 'wan-quota-exceeded',
            usedBytes: wanState.usedBytes,
            quotaBytes: wanState.quotaBytes
          })
        }

        res.writeHead(200, {
          'Content-Type': got.mime || 'application/octet-stream',
          'Content-Length': buf.length,
          'Cache-Control': 'private, max-age=86400, immutable',
          'Access-Control-Allow-Origin': '*'
        })

        if (!wan) return res.end(buf)

        const limiter = makeThrottleStream(wanLimitBpsNow())
        let sent = 0
        let finished = false
        const done = (byteCount) => {
          if (finished) return
          finished = true
          const n = Number(byteCount) || 0
          if (n > 0) wanRecord(n)
        }
        limiter.on('data', (c) => { sent += c.length })
        limiter.on('error', () => { try { res.destroy() } catch (e) {} done(sent) })
        limiter.on('end', () => done(sent))
        res.on('finish', () => done(sent))
        res.on('close', () => done(sent))
        try {

          const src = Readable.from((function* () {
            for (let off = 0; off < buf.length; off += FILE_CHUNK_BYTES) {
              yield buf.subarray(off, off + FILE_CHUNK_BYTES)
            }
          })(), { objectMode: false })
          src.pipe(limiter).pipe(res)
        } catch (e) { try { res.destroy() } catch (x) {} done(sent) }
        return
      }

      if (p === '/file' && req.method === 'GET') {
        const got = resolveFilePath(String(url.searchParams.get('path') || ''))
        if (!got) return sendJson(res, 404, { ok: false, error: 'no-such-file' })

        try {
          log('[file] 请求 range=' + String(req.headers['range'] || '-') +
              ' size=' + got.size + ' wan=' + isRemoteLink(req) +
              ' ua=' + String(req.headers['user-agent'] || '-').slice(0, 40))
        } catch (eL) { }

        phoneLastSeen = Date.now()
        noteDevice(req)

        const wan = isRemoteLink(req)
        const wanState = wan ? wanStateNow() : null

        const dlCap = wan ? wanUploadMaxNow() : 0
        if (wan && dlCap > 0 && got.size > dlCap) {
          return sendJson(res, 413, {
            ok: false,
            error: 'file-too-large',
            sizeBytes: got.size,
            limitBytes: dlCap,
            scope: 'wan'
          })
        }

        if (wan && wanState && wanState.quotaBytes > 0 && wanState.usedBytes >= wanState.quotaBytes) {
          return sendJson(res, 429, {
            ok: false,
            error: 'wan-quota-exceeded',
            usedBytes: wanState.usedBytes,
            quotaBytes: wanState.quotaBytes
          })
        }

        const name = basename(got.path)

        const range = parseRangeHeader(req.headers['range'], got.size)
        if (range === 'unsatisfiable') {
          res.writeHead(416, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Range': 'bytes */' + got.size,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Expose-Headers': 'x-file-name, x-file-bytes, content-length, content-range, accept-ranges'
          })
          res.end(JSON.stringify({ ok: false, error: 'range-unsatisfiable', sizeBytes: got.size }))
          return
        }
        const partial = range !== null
        const startByte = partial ? range.start : 0
        const endByte = partial ? range.end : got.size - 1
        const sendBytes = got.size === 0 ? 0 : (endByte - startByte + 1)
        const headOn = {
          'Content-Type': mimeOfName(name) || 'application/octet-stream',
          'Content-Length': sendBytes,
          'x-file-name': encodeURIComponent(name),
          'x-file-bytes': String(got.size),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'x-file-name, x-file-bytes, content-length, content-range, accept-ranges'
        }
        if (partial) headOn['Content-Range'] = 'bytes ' + startByte + '-' + endByte + '/' + got.size
        res.writeHead(partial ? 206 : 200, headOn)

        const src = fs.createReadStream(got.path, { start: startByte, end: endByte, highWaterMark: FILE_CHUNK_BYTES })
        let sent = 0
        let finished = false

        const done = (byteCount) => {
          if (finished) return
          finished = true
          if (wan) {
            const n = Number(byteCount) || 0
            if (n > 0) wanRecord(n)
          }
        }

        if (wan) {

          const limiter = makeThrottleStream(wanLimitBpsNow())
          limiter.on('data', (chunk) => { sent += chunk.length })
          src.on('error', () => { try { limiter.destroy() } catch (e) {} done(sent) })
          limiter.on('error', () => { try { res.destroy() } catch (e) {} done(sent) })
          limiter.on('end', () => done(sent))
          res.on('finish', () => done(sent))
          res.on('close', () => {
            done(sent)
            try {
              log('[file] 公网结束 sent=' + sent + '/' + got.size + (res.writableFinished ? ' 完整' : ' 中断'))
            } catch (eC) { }
          })
          try { src.pipe(limiter).pipe(res) } catch (e) { try { res.destroy() } catch (x) {} done(sent) }
          return
        }

        src.on('data', (chunk) => { sent += chunk.length })
        src.on('error', () => { try { res.destroy() } catch (e) {} })

        res.on('close', () => {
          try {
            log('[file] 结束 sent=' + sent + '/' + got.size + (res.writableFinished ? ' 完整' : ' 中断'))
          } catch (eC) { }
        })
        try { src.pipe(res) } catch (e) { try { res.destroy() } catch (x) {} }
        return
      }

      if (p === '/screen/displays' && req.method === 'GET') {
        const list = listDisplays()
        return sendJson(res, 200, { ok: true, displays: list, count: list.length })
      }

      if (p === '/screen/prepare' && req.method === 'GET') {
        phoneLastSeen = Date.now()
        noteDevice(req)

        if (isRemoteLink(req) && !isSvipLive()) {
          return sendJson(res, 403, { ok: false, error: 'need-svip', message: '公网看电脑需要开通 SVIP' })
        }

        if (isFfmpegReady()) {

          const av0 = screenAvailable()
          if (!av0.ok) {
            const dtx0 = diagText(screenDiag())
            log('[screen] prepare：组件在但不可用 ' + String(av0.reason) + (dtx0 ? '｜' + dtx0 : ''))
            return sendJson(res, 200, {
              ok: false, ready: false, downloaded: false, cached: true,
              error: 'screen-unavailable',
              reason: String(av0.reason || ''),
              message: dtx0 || String(av0.hint || '这台电脑现在无法采集画面'),
              hint: String(av0.hint || ''),
              installHint: 'winget install Gyan.FFmpeg'
            })
          }

          const d0 = screenDiag()
          return sendJson(res, 200, {
            ok: true, ready: true, downloaded: false, cached: true,

            diag: d0 && d0.at && !d0.recovered && (Date.now() - d0.at) < 180000 ? diagText(d0) : ''
          })
        }

        const before = dlProgressNow()
        if (before.pct >= 0 && before.pct < 100 && (Date.now() - before.at) < 600000) {
          return sendJson(res, 202, {
            ok: true, ready: false, downloading: true,
            pct: before.pct, gotBytes: before.got, totalBytes: before.total
          })
        }

        if (before.pct < 0 && before.err) {
          return sendJson(res, 200, {
            ok: false, ready: false, error: 'download-failed',
            message: before.err
          })
        }

        setDlProgress(0, 0, 0)
        ensureScreenReady(
          (pct, got, total) => { setDlProgress(pct, got, total) },
          log
        ).then((r) => {
          if (r && r.ok) {
            setDlProgress(100, 0, 0)
            log('[screen] ffmpeg 准备完成 downloaded=' + String(r.downloaded === true))
          } else {
            const msg = String((r && r.error) || '下载失败')
            setDlProgress(-1, 0, 0, msg)
            log('[screen] ffmpeg 准备失败：' + msg)
          }
        }).catch((e) => {
          setDlProgress(-1, 0, 0, String((e && e.message) || e))
        })
        return sendJson(res, 202, {
          ok: true, ready: false, downloading: true,
          pct: 0, gotBytes: 0, totalBytes: 0,
          note: 'started'
        })
      }

      if (p === '/screen/live.m3u8' && req.method === 'GET') {
        phoneLastSeen = Date.now()
        noteDevice(req)

        const screenWan = isRemoteLink(req)
        if (screenWan) {

          if (!isSvipLive()) {
            log('[screen] 公网被拒：非 SVIP')
            return sendJson(res, 403, {
              ok: false,
              error: 'need-svip',
              message: '公网看电脑需要开通 SVIP'
            })
          }

          const ss = wanStateNow()
          if (ss.quotaBytes > 0 && ss.usedBytes >= ss.quotaBytes) {
            log('[screen] 公网被拒：额度用完 used=' + ss.usedBytes + '/' + ss.quotaBytes)
            return sendJson(res, 429, {
              ok: false,
              error: 'wan-quota-exceeded',
              usedBytes: ss.usedBytes,
              quotaBytes: ss.quotaBytes,
              message: '本月公网流量已用完，看电脑功能已停用'
            })
          }
        }

        const ffReady = await ensureScreenReady(
          (pct, got, total) => { setDlProgress(pct, got, total) },
          log
        )
        if (!ffReady.ok) {
          setDlProgress(-1, 0, 0, String(ffReady.error || ''))
          log('[screen] ffmpeg 未就绪：' + String(ffReady.reason))
          return sendJson(res, 503, {
            ok: false,
            error: 'ffmpeg-not-ready',
            reason: ffReady.reason || '',
            message: String(ffmpegErrorText({ reason: ffReady.reason, error: ffReady.error }) || '看电脑需要的组件下载失败')
          })
        }

        const av = screenAvailable()
        if (!av.ok) {
          log('[screen] 不可用：' + av.reason)
          return sendJson(res, 503, {
            ok: false,
            error: 'screen-unavailable',
            reason: av.reason,
            hint: av.hint || '这台电脑没装 ffmpeg',
            installHint: 'winget install Gyan.FFmpeg'
          })
        }

        const wantDispHls = resolveDisplay(url.searchParams.get('display'))
        const wantProfileHls = streamProfileNow()
        if (hlsBusy() && (streamMode() !== 'hls' || activeDisplay() !== wantDispHls || !captureMatchesProfile(activeProfile(), wantProfileHls))) {
          log('[screen] 画质/帧率/显示器变化，重开 hls 采集')
          stopHls()
        }
        if (!hlsBusy()) {

          const got = startHls({ display: wantDispHls })
          if (!got.ok) {

            const dtx = diagText(screenDiag())
            log('[screen] 启动失败：' + got.reason + (dtx ? '｜' + dtx : ''))
            return sendJson(res, 503, {
              ok: false,
              error: got.reason || 'start-failed',
              reason: got.reason || '',
              message: dtx || '电脑端画面采集启动失败',
              diag: dtx
            })
          }
          log('[screen] 开始采集 enc=' + got.encoder)
        }

        let m = readM3u8()
        if (m === null) {
          const waitStart = Date.now()
          log('[screen] 分片未就绪，等待中（ffmpeg 首次启动通常 2~8 秒）…')

          for (let wi = 0; wi < 175; wi++) {
            await new Promise((r) => setTimeout(r, 200))
            m = readM3u8()
            if (m !== null) {
              log('[screen] 分片就绪，等待 ' + String(Date.now() - waitStart) + 'ms')
              break
            }
          }
        }
        if (m === null) {

          const dtx = diagText(screenDiag())
          log('[screen] 分片 35 秒仍未就绪，返回 503' + (dtx ? '｜' + dtx : ''))
          res.writeHead(503, { 'Retry-After': '2', 'Content-Type': 'text/plain; charset=utf-8' })
          return res.end('segments not ready' + (dtx ? '｜' + dtx : ''))
        }

        const segTk = encodeURIComponent(tokenOf(req, url) || '')

        const segPrefix = ''
        const rewritten = String(m).split('\n').map((ln) => {
          const s = ln.trim()
          if (/^seg\d{1,8}\.ts$/.test(s)) {
            return segPrefix + s + '?token=' + segTk
          }
          return ln
        }).join('\n')
        res.writeHead(200, {
          'Content-Type': 'application/vnd.apple.mpegurl',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*'
        })
        return res.end(rewritten)
      }

      if (p === '/screen/live.flv' && req.method === 'GET') {
        phoneLastSeen = Date.now()
        noteDevice(req)

        const flvWan = isRemoteLink(req)
        if (flvWan) {
          if (!isSvipLive()) {
            log('[screen] flv 公网被拒：非 SVIP')
            return sendJson(res, 403, { ok: false, error: 'need-svip', message: '公网看电脑需要开通 SVIP' })
          }
          const ss0 = wanStateNow()
          if (ss0.quotaBytes > 0 && ss0.usedBytes >= ss0.quotaBytes) {
            log('[screen] flv 公网被拒：额度用完 used=' + ss0.usedBytes + '/' + ss0.quotaBytes)
            return sendJson(res, 429, {
              ok: false,
              error: 'wan-quota-exceeded',
              usedBytes: ss0.usedBytes,
              quotaBytes: ss0.quotaBytes,
              message: '本月公网流量已用完，看电脑功能已停用'
            })
          }
        }

        const ffReadyFlv = await ensureScreenReady(
          (pct, got, total) => { setDlProgress(pct, got, total) },
          log
        )
        if (!ffReadyFlv.ok) {
          setDlProgress(-1, 0, 0, String(ffReadyFlv.error || ''))
          log('[screen] flv ffmpeg 未就绪：' + String(ffReadyFlv.reason))
          return sendJson(res, 503, {
            ok: false,
            error: 'ffmpeg-not-ready',
            reason: ffReadyFlv.reason || '',
            message: String(ffmpegErrorText({ reason: ffReadyFlv.reason, error: ffReadyFlv.error }) || '看电脑需要的组件下载失败')
          })
        }

        const avFlv = screenAvailable()
        if (!avFlv.ok) {
          log('[screen] flv 不可用：' + avFlv.reason)
          return sendJson(res, 503, {
            ok: false,
            error: 'screen-unavailable',
            reason: avFlv.reason,
            hint: avFlv.hint || '这台电脑没装 ffmpeg',
            installHint: 'winget install Gyan.FFmpeg'
          })
        }

        if (hlsBusy() && streamMode() !== 'flv') {
          log('[screen] flv 请求到来，先停掉在跑的 hls 采集')
          stopHls()
        }

        const wantDisp = resolveDisplay(url.searchParams.get('display'))
        const wantProfile = streamProfileNow()
        if (hlsBusy() && streamMode() === 'flv' && (activeDisplay() !== wantDisp || !captureMatchesProfile(activeProfile(), wantProfile))) {
          log('[screen] flv 切换显示器或画质/帧率 ' + String(activeDisplay()) + ' -> ' + String(wantDisp) + '，重开采集')
          stopHls()
        }
        if (!hlsBusy()) {
          const gotFlv = startFlv({ display: wantDisp })
          if (!gotFlv.ok) {
            const dtx = diagText(screenDiag())
            log('[screen] flv 启动失败：' + gotFlv.reason + (dtx ? '｜' + dtx : ''))
            return sendJson(res, 503, {
              ok: false,
              error: gotFlv.reason || 'start-failed',
              reason: gotFlv.reason || '',
              message: dtx || '电脑端画面采集启动失败',
              diag: dtx
            })
          }
          log('[screen] 开始 flv 采集 enc=' + gotFlv.encoder)
        } else if (streamMode() === 'flv') {

          log('[screen] 复用已有 flv 采集')
        }

        const live = flvCurrent()
        if (!live || !live.stream) {
          return sendJson(res, 503, { ok: false, error: 'flv-not-ready', message: '画面还没准备好，请重试' })
        }

        let sentFlv = 0
        const meter = new Transform({
          transform(chunk, enc, cb) {
            sentFlv += chunk.length
            cb(null, chunk)
          }
        })
        res.writeHead(200, {
          'Content-Type': 'video/x-flv',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
          'Connection': 'keep-alive',

          'X-Accel-Buffering': 'no'
        })
        try { if (typeof res.flushHeaders === 'function') res.flushHeaders() } catch (e) { }

        let done = false
        const finish = () => {
          if (done) return
          done = true
          if (live.touch) live.touch()
          if (flvWan && sentFlv > 0) wanRecord(sentFlv)
        }
        res.on('close', () => {
          finish()

          if (typeof live.close === 'function') { try { live.close() } catch (e) { } }
        })

        const src = live.stream
        src.on('error', () => { try { res.destroy() } catch (e) { } })
        if (flvWan) {
          const thr = makeThrottleStream(wanLimitBpsNow())
          src.pipe(meter).pipe(thr).pipe(res)
        } else {
          src.pipe(meter).pipe(res)
        }
        src.on('end', () => { finish(); try { res.end() } catch (e) { } })
        return
      }

      if (req.method === 'GET' && /^\/screen\/seg\d{1,8}\.ts$/.test(p)) {

        if (tokenOf(req, url) !== o.getToken()) {
          return sendJson(res, 401, { ok: false, error: '访问码不对' })
        }
        const name = p.slice('/screen/'.length)
        const fp = readSegment(name)
        if (!fp) {
          return sendJson(res, 404, { ok: false, error: 'no-such-segment', name: name })
        }
        let st = null
        try { st = fs.statSync(fp) } catch (e) { st = null }
        if (!st || !st.isFile()) {
          return sendJson(res, 404, { ok: false, error: 'no-such-segment', name: name })
        }

        const segWan = isRemoteLink(req)
        if (segWan) {
          const ss = wanStateNow()
          if (ss.quotaBytes > 0 && ss.usedBytes >= ss.quotaBytes) {
            log('[screen] 分片被拒：额度用完 used=' + ss.usedBytes + '/' + ss.quotaBytes)
            return sendJson(res, 429, {
              ok: false,
              error: 'wan-quota-exceeded',
              usedBytes: ss.usedBytes,
              quotaBytes: ss.quotaBytes
            })
          }
        }

        res.writeHead(200, {
          'Content-Type': 'video/mp2t',
          'Content-Length': st.size,
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*'
        })
        const segSrc = fs.createReadStream(fp)
        segSrc.on('error', () => { try { res.destroy() } catch (e2) { } })
        if (!segWan) {

          return segSrc.pipe(res)
        }

        const segLimit = wanLimitBpsNow()
        const segSent = { n: 0 }
        const segDone = () => {
          if (segSent.n > 0) { wanRecord(segSent.n) }
          segSent.n = 0
        }
        if (segLimit > 0) {
          const lim = makeThrottleStream(segLimit)
          lim.on('data', (c) => { segSent.n += c.length })
          lim.on('end', segDone)
          res.on('close', segDone)
          segSrc.on('error', () => { try { lim.destroy() } catch (e3) { } segDone() })
          try { segSrc.pipe(lim).pipe(res) } catch (e4) { try { res.destroy() } catch (e5) { } segDone() }
          return
        }
        segSrc.on('data', (c) => { segSent.n += c.length })
        res.on('close', segDone)
        try { segSrc.pipe(res) } catch (e6) { try { res.destroy() } catch (e7) { } segDone() }
        return
      }

      if (p === '/screen/stop' && (req.method === 'POST' || req.method === 'GET')) {
        stopHls()

        try { clearHlsDir() } catch (e) { }
        log('[screen] 停止采集')
        return sendJson(res, 200, { ok: true })
      }

      if (p === '/screen/input' && req.method === 'POST') {
        phoneLastSeen = Date.now()
        noteDevice(req)

        const inWan = isRemoteLink(req)
        if (inWan && !isSvipLive()) {
          return sendJson(res, 403, { ok: false, error: 'need-svip', message: '公网控制电脑需要开通 SVIP' })
        }

        const body = await readBody(req, 16384)
        const op = String(body.op || '')

        if (op === 'status') {
          return sendJson(res, 200, { ok: true, streaming: hlsBusy(), control: screenControlInfo() })
        }
        if (op === 'allow' || op === 'deny') {
          const next = op === 'allow'
          const okWrite = setControlAllowed(next, log)
          log('[screen] 手机控制开关 → ' + (next ? '开' : '关') + (okWrite ? '' : '（写盘失败，仅本进程生效）'))
          return sendJson(res, 200, { ok: true, control: screenControlInfo() })
        }

        if (!hlsBusy()) {
          return sendJson(res, 409, { ok: false, error: 'no-stream', message: '当前没有人在看画面' })
        }
        if (!controlAllowed()) {
          return sendJson(res, 403, { ok: false, error: 'control-off', message: '手机上还没打开「控制电脑」' })
        }

        if (op === 'move') {

          const ok = inputMove(Number(body.dx || 0), Number(body.dy || 0), log, activeGeometry())
          return sendJson(res, 200, { ok: ok, warm: screenControlInfo().warm })
        }
        if (op === 'click' || op === 'rightclick') {
          const ok = inputClick(op === 'rightclick')
          return sendJson(res, 200, { ok: ok })
        }
        if (op === 'wheel') {
          const ok = inputWheel(Number(body.delta || 0))
          return sendJson(res, 200, { ok: ok })
        }
        return sendJson(res, 400, { ok: false, error: '未知 op' })
      }

      if (p === '/upload' && req.method === 'POST') {
        const rawName = String(url.searchParams.get('name') || '').trim()
        if (!rawName) return sendJson(res, 400, { ok: false, error: '缺少 name' })
        const wantName = safeUploadName(rawName)
        const sessionId = String(url.searchParams.get('sessionId') || '').trim()
        const text = String(url.searchParams.get('text') || '')
        const mode = url.searchParams.get('mode') === 'steer' ? 'steer' : 'queue'
        const notify = url.searchParams.get('notify') !== '0'

        const lenRaw = req.headers['content-length']
        const length = Number(lenRaw)

        const hasLength = !(lenRaw == null || !Number.isFinite(length) || length < 0)

        const qSizeRaw = url.searchParams.get('size')
        const qSizeNum = qSizeRaw == null ? NaN : Number(String(qSizeRaw).trim())
        const qBytes = Number.isFinite(qSizeNum) && qSizeNum > 0 ? Math.floor(qSizeNum) : 0
        const declared = hasLength ? length : (qBytes > 0 ? qBytes : -1)

        phoneLastSeen = Date.now()
        noteDevice(req)

        const wan = isRemoteLink(req)

        const p2pUp = isP2pPeer(req)
        const wanLike = wan || p2pUp
        const wanState = wan ? wanStateNow() : null
        if (declared < 0 && wanLike) {
          log('[upload] 公网/P2P chunked 且未声明 size → 411 length-required ' + wantName)
          return sendJson(res, 411, { ok: false, error: 'length-required' })
        }
        if (wanLike && !hasLength && declared > 0) {
          log('[upload] 公网/P2P chunked，采用客户端声明长度 ' + declared + ' ' + wantName)
        }

        const ulCap = wanLike ? wanUploadMaxNow() : 0
        if (wanLike && ulCap > 0 && declared > ulCap) {

          res.on('finish', () => { setTimeout(() => { try { req.destroy() } catch (e) { } }, 200) })
          return sendJson(res, 413, {
            ok: false,
            error: 'file-too-large',
            sizeBytes: declared,
            limitBytes: ulCap,
            scope: 'wan'
          })
        }

        if (wan && wanState && wanState.quotaBytes > 0 && declared > 0 && wanState.usedBytes + declared > wanState.quotaBytes) {
          log('[upload] 公网月额度不足 ' + wantName + '（已用 ' + wanState.usedBytes + ' + 声明 ' + declared + ' > 额度 ' + wanState.quotaBytes + '）→ 429')
          return sendJson(res, 429, {
            ok: false,
            error: 'wan-quota-exceeded',
            usedBytes: wanState.usedBytes,
            quotaBytes: wanState.quotaBytes
          })
        }
        if (wan && wanState && wanState.quotaBytes > 0 && wanState.usedBytes >= wanState.quotaBytes) {
          return sendJson(res, 429, {
            ok: false,
            error: 'wan-quota-exceeded',
            usedBytes: wanState.usedBytes,
            quotaBytes: wanState.quotaBytes
          })
        }

        const dir = inboxDir()
        try { fs.mkdirSync(dir, { recursive: true }) } catch (e) { }
        const tmpPath = join(dir, UPLOAD_TMP_PREFIX + Date.now().toString(36) + '-' + crypto.randomBytes(6).toString('hex'))
        let got = null

        log('[upload] 开始收 ' + wantName + '（' + (wanLike ? (wan ? '公网' : 'P2P隧道') : '局域网') + '，' +
          (hasLength ? 'Content-Length=' + length
            : (declared > 0 ? 'chunked 声明 size=' + declared : 'chunked 无长度')) + '）')
        try {

          got = await receiveToFile(req, tmpPath, wanLike ? wanLimitBpsNow() : 0, wanLike ? ulCap : 0, UPLOAD_IDLE_MS)
        } catch (e) {
          const msg = String((e && e.message) || e)
          if (msg === 'upload-aborted') {
            try { sendJson(res, 400, { ok: false, error: 'upload-aborted' }) } catch (x) { }
            return
          }
          if (msg === 'file-too-large') {

            const overBytes = Number(e && e.bytes) || 0
            log('[upload] 收流超限 ' + wantName + '（已收 ' + overBytes + ' > 上限 ' + ulCap + '）→ 413')
            res.on('finish', () => { setTimeout(() => { try { req.destroy() } catch (x) { } }, 200) })
            try { req.unpipe() } catch (x) { }
            return sendJson(res, 413, {
              ok: false,
              error: 'file-too-large',
              sizeBytes: overBytes,
              limitBytes: ulCap,
              scope: 'wan'
            })
          }
          if (msg === 'upload-stalled' || msg === 'upload-no-first-byte') {

            const idleMs = Number(e && e.idleMs) || 0
            const stallBytes = Number(e && e.bytes) || 0
            log('[upload] 收流停滞 ' + wantName + '（' + msg + '，空闲 ' + idleMs + 'ms，已收 ' + stallBytes + ' bytes）→ 504')
            try { req.unpipe() } catch (x) { }
            return sendJson(res, 504, {
              ok: false,
              error: msg,
              idleMs: idleMs,
              bytes: stallBytes
            })
          }
          log('[upload] 收文件失败 ' + wantName + ': ' + msg)
          return sendJson(res, 500, { ok: false, error: 'upload-failed' })
        }

        const bytes = Number(got && got.bytes) || 0

        if (wanLike && ulCap > 0 && bytes > ulCap) {
          try { fs.unlinkSync(tmpPath) } catch (e) { }
          return sendJson(res, 413, {
            ok: false,
            error: 'file-too-large',
            sizeBytes: bytes,
            limitBytes: ulCap,
            scope: 'wan'
          })
        }

        if (bytes <= 0) {
          try { fs.unlinkSync(tmpPath) } catch (e) { }
          return sendJson(res, 400, { ok: false, error: 'empty-file' })
        }

        let saved = null
        try {
          saved = await runUploadSink({ sessionId: sessionId, name: wantName, tmpPath: tmpPath, bytes: bytes, text: text, mode: mode, notify: notify })
        } catch (e) {
          try { fs.unlinkSync(tmpPath) } catch (x) { }
          log('[upload] 落地失败 ' + wantName + ': ' + ((e && e.message) || e))
          return sendJson(res, 500, { ok: false, error: 'upload-failed' })
        }

        if (wan && bytes > 0) wanRecord(bytes)
        log('[upload] ' + (wanLike ? (wan ? '公网' : 'P2P隧道') : '局域网') + ' 收到 ' + wantName + '（' + bytes + ' bytes）→ ' + saved.path)

        return sendJson(res, 200, {
          ok: true,
          path: saved.path,
          bytes: bytes,
          name: saved.name || wantName,
          notified: saved.notified === true
        })
      }
      if (p === '/cmd' && req.method === 'POST') {

        const cmdWan = isRemoteLink(req)
        const cmdP2p = isP2pPeer(req)
        const cmdLike = cmdWan || cmdP2p
        const body = await readBody(req, cmdLike ? 36e6 : Infinity)
        const op = String(body.op || '')
        if (!op) return sendJson(res, 400, { ok: false, error: '缺少 op' })

        const meta = { wan: cmdLike, record: cmdWan ? wanRecord : null, limitBytes: wanUploadMaxNow(), toolBody: wantsToolBody(req) }
        return sendJson(res, 200, { ok: true, result: await o.runCommand(op, body.payload || {}, meta) })
      }
      return sendJson(res, 404, { ok: false, error: '未知路径 /dsh-console' + p })
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: (e && e.message) || String(e) })
    }
  }

  return {
    start() {
      return new Promise((resolve) => {

        const rawPort = Number(o.port)
        const basePort = Number.isFinite(rawPort) && rawPort >= 0 ? rawPort : 8899
        let tries = 0
        const attempt = (port) => {
          tries += 1
          server = http.createServer((req, res) => {
            handler(req, res).catch(() => {
              try { sendJson(res, 500, { ok: false, error: '内部错误' }) } catch (e) {  }
            })
          })

          {
            const mpUp = typeof o.mp?.onUpgrade === 'function' ? o.mp.onUpgrade.bind(o.mp) : null

            server.on('upgrade', (req, socket, head) => {
              notePeerCensus(req, 'ws')
              const blockedWs = accessBlockReason(req)
              if (blockedWs !== '') {
                try {
                  socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
                } catch (e) {  }
                try { socket.destroy() } catch (e) {  }
                log('[access] ' + blockedWs + '，拒绝外部 WebSocket')
                return
              }

              {
                let u = null
                try { u = new URL(req.url || '/', 'http://x') } catch (e) { u = null }
                const up2 = u.pathname.replace(/^\/(?:dsh-console|dafeiyu|dsh-dafeiyu-panel)(?:\/[A-Z0-9]{15})?/, '') || '/'
                if (up2 === '/gui' || up2.startsWith('/gui/')) {
                  const gport = Number(o.webGuiPort && o.webGuiPort()) || 0
                  if (!(gport > 0)) { try { socket.destroy() } catch (e) {  } return }

                  {
                    const wsAuth = guiAuthKind(req, u, gport)
                    if (wsAuth === '') {
                      const from = forwardedFor(req) || (req.socket && req.socket.remoteAddress) || '?'
                      log('[gui] 拒绝未授权 WebSocket ' + up2 + ' from ' + String(from))
                      try { socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n') } catch (e) {  }
                      try { socket.destroy() } catch (e) {  }
                      return
                    }
                  }

                  const wsCookieBase = stripDshAuthCookies(req.headers.cookie)
                  const wsPath = (up2.slice(4) || '/') + guiUpstreamSearch(u.search)
                  const wsMerge = (authCookie) => (authCookie !== '' && wsCookieBase !== '')
                    ? (wsCookieBase + '; ' + authCookie)
                    : (authCookie !== '' ? authCookie : wsCookieBase)
                  const wsFail = (line) => {
                    try { socket.write(line) } catch (e) {  }
                    try { socket.destroy() } catch (e) {  }
                  }
                  let wsRetried = false
                  const wsOnce = (authCookie) => new Promise((resolve) => {
                    let settled = false
                    const done = (v) => { if (settled) return; settled = true; resolve(v || '') }
                    const h = Object.assign({}, req.headers)
                    h.host = '127.0.0.1:' + String(gport)
                    delete h.origin
                    delete h.referer
                    const merged = wsMerge(authCookie)
                    if (merged !== '') h.cookie = merged
                    else delete h.cookie
                    const up = http.request({ host: '127.0.0.1', port: gport, method: req.method, path: wsPath, headers: h })
                    up.on('response', (r) => {
                      const st = r.statusCode || 0
                      r.resume()
                      r.on('error', () => done(''))
                      r.on('end', () => {
                        if (st === 401 && !wsRetried) { wsRetried = true; done('retry'); return }
                        done('')
                        wsFail('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
                      })
                    })
                    up.on('upgrade', (r, upSock, upHead) => {
                      settled = true
                      let hh = 'HTTP/1.1 101 Switching Protocols\r\n'
                      for (let i = 0; i < r.rawHeaders.length; i += 2) hh += r.rawHeaders[i] + ': ' + r.rawHeaders[i + 1] + '\r\n'
                      try { socket.write(hh + '\r\n') } catch (e) {  }
                      if (upHead && upHead.length) try { socket.write(upHead) } catch (e) {  }
                      if (head && head.length) try { upSock.write(head) } catch (e) {  }
                      upSock.pipe(socket); socket.pipe(upSock)
                      upSock.on('error', () => { try { socket.destroy() } catch (e) {  } })
                      socket.on('error', () => { try { upSock.destroy() } catch (e) {  } })
                      resolve('')
                    })
                    up.on('error', () => {
                      if (!settled) done('')
                      wsFail('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
                    })
                    up.end()
                  })

                  guiCookie(gport, false).then(async (ck0) => {
                    const first = await wsOnce(ck0)
                    if (first !== 'retry') return
                    const ck2 = await guiCookie(gport, true)
                    if (ck2 === '') {
                      wsFail('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
                      return
                    }
                    await wsOnce(ck2)
                  }).catch(() => { try { socket.destroy() } catch (e) {  } })
                  return
                }
              }

              {
                let u9 = null
                try { u9 = new URL(req.url || '/', 'http://x') } catch (e) { u9 = null }
                const p9 = u9 ? (u9.pathname.replace(/^\/(?:dsh-console|dafeiyu|dsh-dafeiyu-panel)(?:\/[A-Z0-9]{15})?/, '') || '/') : '/'

                const gport9 = Number(o.webGuiPort && o.webGuiPort()) || 0
                if (isHostRootPath(p9) && (hasDshAuthCookie(req) || hasConsoleGuiCookie(req, gport9))) {
                  if (!(gport9 > 0)) { try { socket.destroy() } catch (e) {  } return }
                  const h9 = Object.assign({}, req.headers)
                  h9.host = '127.0.0.1:' + String(gport9)
                  delete h9.origin
                  delete h9.referer
                  const up9 = http.request({ host: '127.0.0.1', port: gport9, method: req.method, path: p9 + (u9.search || ''), headers: h9 })
                  up9.on('upgrade', (r9, upSock9, upHead9) => {
                    let hh9 = 'HTTP/1.1 101 Switching Protocols\r\n'
                    for (let i = 0; i < r9.rawHeaders.length; i += 2) hh9 += r9.rawHeaders[i] + ': ' + r9.rawHeaders[i + 1] + '\r\n'
                    try { socket.write(hh9 + '\r\n') } catch (e) {  }
                    if (upHead9 && upHead9.length) try { socket.write(upHead9) } catch (e) {  }
                    if (head && head.length) try { upSock9.write(head) } catch (e) {  }
                    upSock9.pipe(socket); socket.pipe(upSock9)
                    upSock9.on('error', () => { try { socket.destroy() } catch (e) {  } })
                    socket.on('error', () => { try { upSock9.destroy() } catch (e) {  } })
                  })
                  up9.on('error', () => { try { socket.destroy() } catch (e) {  } })
                  up9.end()
                  return
                }
              }
              if (mpUp) { mpUp(req, socket, head); return }
              socket.destroy()
            })
          }
          server.on('error', (e) => {
            try { server.close() } catch (x) {  }
            server = null
            if (e && e.code === 'EADDRINUSE' && tries < MAX_TRIES) {

              if (!o.allowShift) {
                log('⚠ 端口 ' + port + ' 被占用。')
                log('  手机只认 8899，请关掉占用它的程序（多半是旧的 dsh-console 实例）再重启 DSH。')
                log('  确实要换端口：给插件配置加 "port": 8900，并让手机端同步改。')
                resolve(null)
                return
              }
              log('  端口 ' + port + ' 被占用，换一个…')
              setTimeout(() => attempt(port + 1), 120)
              return
            }
            log('⚠ 局域网服务起不来：' + ((e && e.message) || e))
            resolve(null)
          })
          server.listen(port, '0.0.0.0', () => {
            const addr = server.address()
            boundPort = (addr && addr.port) || port
            boundPortRef.value = boundPort
            startDiscoveryResponder()
            const urls = lanUrls(boundPort)
            const code = ensurePairCode()
            log('  ── 扫码连接已就绪 ──')
            if (!urls.length) log('  ⚠ 没找到局域网 IP。确认电脑连着 WiFi/网线。')
            log('  配对码：' + code)
            if (boundPort !== basePort) log('  （端口自动换成了 ' + boundPort + '）')
            if (o.mp && typeof o.mp.onUpgrade === 'function') {
              log('  鸿蒙客户端：' + (urls[0] || '?') + '/mp  （配对码换 Cookie 后可用）')
            }
            resolve({ port: boundPort, urls, code })
          })
        }
        attempt(basePort)
      })
    },
    stop() {

      try { stopHls() } catch (e) { }
      if (server) { try { server.close() } catch (e) {  } }
      server = null
      stopDiscoveryResponder()

      if (p2p) { try { p2p.close() } catch (e) {  } }
      p2p = null
      p2pStarting = null
      p2pBoundFor = null
      boundPortRef.value = 0
    },
    get port() { return boundPort },
    get urls() { return lanUrls(boundPort) },

    payView() { return payView() },
    getPairCode() { return masterOn() ? ensurePairCode() : '' },
    peekPairCode() { return masterOn() ? currentPairCode() : '' },
    getPhoneLastSeen() { return phoneLastSeen },

    rosterSummary() {
      try {
        const devices = deviceRoster()
        let paired = 0
        let seen = 0
        for (const d of devices) {
          const p = Number(d && d.pairedAt) || 0
          const s = Number(d && d.lastSeen) || 0
          if (p > paired) paired = p
          if (s > seen) seen = s
        }
        return { deviceCount: devices.length, pairedAt: paired, phoneSeenAt: seen }
      } catch (e) { return { deviceCount: 0, pairedAt: 0, phoneSeenAt: 0 } }
    },

    getRemotePair() { return remotePairOn() },

    getMaster() { return masterOn() },

    getAccess() { return accessNow() },

    ensureRemoteCode,
    peekRemoteCode() { return remoteCode },

    refreshRemoteCode() {
      remoteCode = ''
      remoteExp = 0
      remotePubAt = 0
      remotePubErr = ''
      return ensureRemoteCode()
    },

    remoteCodeLeftMs() { return remoteCode ? Math.max(0, remoteExp - Date.now()) : 0 },

    noteStreamLink,

    setMp(mp) { o.mp = mp || null },

    e2eStatus() {
      try { return e2eStatus() } catch (e) { return { on: false, ready: false, version: E2E_VER, lastErr: 'status-exception' } }
    },

    setE2eEnabled(on) {
      try {
        o.e2eEnabled = on === true
        e2eState.enabled = o.e2eEnabled
        if (!o.e2eEnabled) e2eClearKey('')
        return { ok: true, on: o.e2eEnabled }
      } catch (e) { return { ok: false, error: String((e && e.message) || e) } }
    },

    installE2eKey(p) {
      try {
        const ok = e2eInstallKey(p && p.key, p && p.myLongPub, p && p.peerLongPub)
        return { ok: ok }
      } catch (e) { return { ok: false, error: String((e && e.message) || e) } }
    },

    clearE2eKey(reason) {
      try { e2eClearKey(reason || 'cleared'); return { ok: true } } catch (e) { return { ok: false } }
    },

    internalHeaders() { return { [INTERNAL_HEADER]: internalSecret } },

    setTunnel(fn) { o.tunnelStatus = typeof fn === 'function' ? fn : null },

    p2pStatus() { return p2pView() },

    p2pOffer() { return p2p ? p2p.offer() : null },
    startP2p() { return ensureP2p() },

    panelData,

    setPreferredAddr(ip) {
      const want = String(ip == null ? '' : ip).trim()
      if (want === '' || want === 'auto') {
        addrStore.setPreferred('')
        return { ok: true, preferred: '' }
      }
      const list = lanAddresses()
      const hit = list.find((a) => normalizeAddrIp(a.address) === normalizeAddrIp(want))
      if (!hit) return { ok: false, preferred: addrStore.getPreferred(), error: '这个 IP 不是本机当前的局域网地址' }
      addrStore.setPreferred(normalizeAddrIp(hit.address))
      return { ok: true, preferred: normalizeAddrIp(hit.address) }
    },

    firewallNow
  }
}

const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url))
const PET_DIR_CANDIDATES = [
  process.env.DSH_CONSOLE_PET_DIR,
  join(PLUGIN_DIR, '..', 'assets'),
  'D:/dsh-console-hm/images'
].filter((d) => typeof d === 'string' && d !== '')

function petPath(fileName) {
  let first = null
  for (const dir of PET_DIR_CANDIDATES) {
    const p = dir + '/' + fileName
    try { if (fs.existsSync(p)) return p } catch (e) {  }
    if (first === null) first = dir
  }

  return (first === null ? 'D:/dsh-console-hm/images' : first) + '/' + fileName
}

function sendPet(res, theme, o) {
  const configured = theme === 'light'
    ? (o && o.petLightPath)
    : (o && o.petDarkPath)
  const file = configured || petPath(theme === 'light' ? 'pet.png' : 'pet-dark.png')
  try {
    const buf = fs.readFileSync(file)
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*'
    })
    res.end(buf)
  } catch (e) {

    const transparent = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': transparent.length,
      'Cache-Control': 'no-store'
    })
    res.end(transparent)
  }
}
