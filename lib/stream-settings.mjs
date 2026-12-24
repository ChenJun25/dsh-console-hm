import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const STREAM_QUALITY_OPTIONS = ['1080P', '720P']
export const STREAM_FPS_OPTIONS = [60, 30]
export const STREAM_DEFAULT_SETTINGS = Object.freeze({ quality: '720P', fps: 30 })

const QUALITY_WIDTH = { '1080P': 1920, '720P': 1280 }
const QUALITY_HEIGHT = { '1080P': 1080, '720P': 720 }
const BITRATE_TABLE = {
  '720P': { 30: '4M', 60: '6M' },
  '1080P': { 30: '8M', 60: '12M' }
}

export function streamSettingsPath() {
  const env = String(process.env.DSH_CONSOLE_STREAM_SETTINGS || '').trim()
  return env || path.join(os.homedir(), '.dsh', 'dsh-console-stream.json')
}

function normQuality(v) {
  const s = String(v == null ? '' : v).trim().toUpperCase()
  if (s === '1080P' || s === '1080') return '1080P'
  if (s === '720P' || s === '720') return '720P'
  return ''
}

function normFps(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, '')
  const m = /^(\d+)(?:fps)?$/.exec(s)
  if (!m) return 0
  const n = Number(m[1])
  return n === 60 || n === 30 ? n : 0
}

export function normalizeStreamSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  return {
    quality: normQuality(src.quality) || STREAM_DEFAULT_SETTINGS.quality,
    fps: normFps(src.fps) || STREAM_DEFAULT_SETTINGS.fps
  }
}

export function profileOfStreamSettings(raw) {
  const s = normalizeStreamSettings(raw)
  const width = QUALITY_WIDTH[s.quality]
  const height = QUALITY_HEIGHT[s.quality]
  const bitrate = BITRATE_TABLE[s.quality][s.fps]
  return {
    quality: s.quality,
    fps: s.fps,
    width,
    height,
    bitrate,
    bitrateMbps: Number(bitrate.replace('M', '')),
    key: s.quality + ':' + width + 'x' + height + '@' + s.fps + '/' + bitrate
  }
}

export function readStreamSettings() {
  try {
    const j = JSON.parse(fs.readFileSync(streamSettingsPath(), 'utf8'))
    return normalizeStreamSettings(j)
  } catch (e) {
    return { quality: STREAM_DEFAULT_SETTINGS.quality, fps: STREAM_DEFAULT_SETTINGS.fps }
  }
}

export function streamProfileNow() {
  return profileOfStreamSettings(readStreamSettings())
}

export function streamSettingsView() {
  const settings = readStreamSettings()
  const profile = profileOfStreamSettings(settings)
  return {
    quality: settings.quality,
    fps: settings.fps,
    qualityLabel: settings.quality,
    fpsLabel: settings.fps + 'fps',
    profile,
    options: { qualities: STREAM_QUALITY_OPTIONS.slice(), fps: STREAM_FPS_OPTIONS.slice() }
  }
}

export function writeStreamSettings(patch) {
  const p = patch && typeof patch === 'object' ? patch : {}
  const cur = readStreamSettings()
  let quality = cur.quality
  let fps = cur.fps
  const hasQ = Object.prototype.hasOwnProperty.call(p, 'quality')
  const hasF = Object.prototype.hasOwnProperty.call(p, 'fps')
  if (!hasQ && !hasF) return { ok: false, error: '没有要修改的画质或帧率' }
  if (hasQ) {
    const q = normQuality(p.quality)
    if (!q) return { ok: false, error: '画质只能选 1080P 或 720P' }
    quality = q
  }
  if (hasF) {
    const f = normFps(p.fps)
    if (!f) return { ok: false, error: '帧率只能选 60fps 或 30fps' }
    fps = f
  }
  const next = { quality, fps }
  try {
    const file = streamSettingsPath()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = file + '.tmp-' + process.pid
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, quality, fps }, null, 2) + '\n', 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    return { ok: false, error: '保存失败：' + String((e && e.message) || e) }
  }
  return { ok: true, settings: next, profile: profileOfStreamSettings(next) }
}
