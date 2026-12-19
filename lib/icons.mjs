
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MARK = 'ICON_ARTWORK={'
const CHUNK = 4 * 1024 * 1024
const TAIL_BYTES = 512 * 1024
const STROKE = '1.3'
const TINT = '#8A8A8E'

function asarCandidates() {
  const out = []
  const push = (p) => { if (p && out.indexOf(p) < 0) out.push(p) }

  try { push(path.join(String(process.resourcesPath || ''), 'app.asar')) } catch (_) { }

  try { push(path.join(path.dirname(String(process.execPath || '')), 'resources', 'app.asar')) } catch (_) { }

  try { push(path.join(path.dirname(String(process.execPath || '')), '..', 'resources', 'app.asar')) } catch (_) { }

  const locals = []
  const pushLocal = (v) => { const s = String(v || ''); if (s !== '' && locals.indexOf(s) < 0) locals.push(s) }
  pushLocal(process.env.LOCALAPPDATA)
  pushLocal(process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'AppData', 'Local') : '')

  try { pushLocal(path.join(os.userInfo().homedir, 'AppData', 'Local')) } catch (_) { }
  try { pushLocal(path.join(os.homedir(), 'AppData', 'Local')) } catch (_) { }
  for (const local of locals) {
    push(path.join(local, 'Programs', 'DeepSeek Harness', 'resources', 'app.asar'))
  }

  try {
    let d = path.dirname(String(process.execPath || ''))
    for (let i = 0; i < 6 && d && d !== path.dirname(d); i += 1) {
      push(path.join(d, 'resources', 'app.asar'))
      d = path.dirname(d)
    }
  } catch (_) { }

  try {
    const roots = []
    for (const letter of 'CDEFGH') {
      const drv = letter + ':'
      try { if (!fs.existsSync(drv + '\\')) continue } catch (_) { continue }
      roots.push(path.join(drv, 'Program Files', 'DeepSeek Harness', 'resources', 'app.asar'))
      roots.push(path.join(drv, 'Program Files (x86)', 'DeepSeek Harness', 'resources', 'app.asar'))
      let users = []
      try { users = fs.readdirSync(path.join(drv, '\\Users')) } catch (_) { users = [] }
      for (const u of users) {
        roots.push(path.join(drv, '\\Users', u, 'AppData', 'Local', 'Programs', 'DeepSeek Harness', 'resources', 'app.asar'))
      }
    }
    for (const r of roots) { push(r) }
  } catch (_) { }
  return out
}

function findAsar() {
  for (const p of asarCandidates()) {
    try { if (fs.statSync(p).isFile()) return p } catch (_) { }
  }
  return ''
}

function scanForMark(fd, size) {
  const overlap = MARK.length - 1
  let pos = 0
  let prev = Buffer.alloc(0)
  while (pos < size) {
    const n = Math.min(CHUNK, size - pos)
    const buf = Buffer.allocUnsafe(n)
    const got = fs.readSync(fd, buf, 0, n, pos)
    if (got <= 0) break
    const chunk = got === n ? buf : buf.subarray(0, got)
    const hay = prev.length > 0 ? Buffer.concat([prev, chunk]) : chunk
    const at = hay.indexOf(MARK)
    if (at >= 0) return pos - prev.length + at
    prev = hay.subarray(Math.max(0, hay.length - overlap))
    pos += got
  }
  return -1
}

function braceEnd(s, start) {
  let depth = 0
  let quote = ''
  for (let i = start; i < s.length; i += 1) {
    const c = s[i]
    if (quote !== '') {
      if (c === '\\') { i += 1; continue }
      if (c === quote) quote = ''
      continue
    }
    if (c === '"' || c === '\'' || c === '`') { quote = c; continue }
    if (c === '{') depth += 1
    else if (c === '}') {
      depth -= 1
      if (depth === 0) return i + 1
    }
  }
  return -1
}

function svgOf(seg) {
  const parts = []
  const re = /`([^`]*)`/g
  let m = re.exec(seg)
  while (m !== null) { parts.push(m[1]); m = re.exec(seg) }
  if (parts.length === 0) return ''

  return parts[parts.length - 1].split('${strokeWidth}').join(STROKE).split('currentColor').join(TINT)
}

function parseTable(table) {
  const marks = []
  const re = /"([a-z0-9-]+)":\{size:/g
  let m = re.exec(table)
  while (m !== null) { marks.push({ pos: m.index, key: m[1] }); m = re.exec(table) }
  const out = {}
  let n = 0
  for (let i = 0; i < marks.length; i += 1) {
    const end = i + 1 < marks.length ? marks[i + 1].pos : table.length
    const svg = svgOf(table.slice(marks[i].pos, end))
    if (svg === '' || svg.indexOf('<svg') !== 0) continue
    out[marks[i].key] = 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64')
    n += 1
  }
  return { icons: out, count: n }
}

let cache = null
let cacheStamp = ''

export function iconsPayload(force) {
  const asar = findAsar()
  if (asar === '') {

    let tried = []
    try { tried = asarCandidates().slice(0, 12) } catch (_) { tried = [] }
    return { ok: false, error: 'asar-not-found', icons: {}, count: 0, source: '', tried: tried }
  }
  let stamp = ''
  try {
    const st = fs.statSync(asar)
    stamp = String(st.size) + ':' + String(Math.round(st.mtimeMs))
  } catch (e) {
    return { ok: false, error: 'stat-failed', icons: {}, count: 0, source: '' }
  }
  if (force !== true && cache !== null && cacheStamp === stamp) {
    return Object.assign({ ok: true, source: asar, stamp: stamp }, cache)
  }
  let fd = -1
  try {
    const size = fs.statSync(asar).size
    fd = fs.openSync(asar, 'r')
    const at = scanForMark(fd, size)
    if (at < 0) return { ok: false, error: 'marker-not-found', icons: {}, count: 0, source: asar }
    const want = Math.min(TAIL_BYTES, Math.max(0, size - at))
    const buf = Buffer.allocUnsafe(want)
    const got = fs.readSync(fd, buf, 0, want, at)
    const head = buf.subarray(0, got).toString('utf8')
    const start = head.indexOf('{')
    if (start < 0) return { ok: false, error: 'brace-not-found', icons: {}, count: 0, source: asar }
    const end = braceEnd(head, start)
    if (end < 0) return { ok: false, error: 'brace-unbalanced', icons: {}, count: 0, source: asar }
    const parsed = parseTable(head.slice(start, end))
    cache = { icons: parsed.icons, count: parsed.count, stamp: stamp }
    cacheStamp = stamp
    return Object.assign({ ok: true, source: asar, stamp: stamp }, cache)
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200), icons: {}, count: 0, source: asar }
  } finally {
    if (fd >= 0) { try { fs.closeSync(fd) } catch (_) { } }
  }
}

export function iconsReset() { cache = null; cacheStamp = '' }
