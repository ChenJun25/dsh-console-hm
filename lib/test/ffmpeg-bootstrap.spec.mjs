import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'

let seq = 0
const TMP_DIRS = []
function tmpDir() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ffm-' + (seq++) + '-'))
  TMP_DIRS.push(d)
  return d
}

const ff = await import('../ffmpeg-bootstrap.mjs')
const dg = await import('../dl-gate.mjs')

after(() => {
  for (const d of TMP_DIRS) { try { fs.rmSync(d, { recursive: true, force: true }) } catch (_) { } }
})

const PAD = Buffer.from('FAKE-FFMPEG-ZIP-BODY-'.repeat(32), 'utf8')
const BODY = PAD
const SHA = createHash('sha256').update(BODY).digest('hex')
const KEYS = ['win32-x64', 'darwin-x64', 'darwin-arm64', 'linux-x64', 'linux-arm64']

function manifest() {
  const files = {}
  for (const k of KEYS) files[k] = { file: 'ffmpeg-test.zip', sha256: SHA, size: BODY.length }
  return { version: 'test-1', files }
}

function fakeFetch(rule = {}) {
  const calls = []
  const fn = async (url) => {
    const u = String(url)
    calls.push(u)
    const kind = u.indexOf('manifest.json') >= 0 ? 'manifest' : 'file'
    const srcId = u.indexOf('cnb.cool') >= 0
      ? 'cnb'
      : (u.indexOf('v4.gh-proxy.org') >= 0 ? 'v4ghproxyorg' : 'ghproxy')
    const conf = rule[srcId] || {}
    const status = conf[kind]
    if (typeof status === 'number' && status !== 200) {
      return { ok: false, status: status, text: async () => (conf.body || '{"ok":false,"reason":"ip-gap"}') }
    }
    if (kind === 'manifest') return { ok: true, status: 200, json: async () => (conf.manifest || manifest()) }
    return { ok: true, status: 200, arrayBuffer: async () => BODY }
  }
  fn.calls = calls
  return fn
}

test('源顺序常量：cnb → v4ghproxyorg → ghproxy（OSS 与自建服已退场，GitHub 一律走镜像前缀）', () => {
  assert.deepEqual(ff.FFMPEG_MIRROR_BASES.map((b) => b.id), ['cnb', 'v4ghproxyorg', 'ghproxy'])
  const bases = ff.FFMPEG_MIRROR_BASES.map((b) => b.base)

  assert.equal(bases[0], 'https://cnb.cool/dshconsole/download/-/releases/download/ffmpeg-2026-11-14')
  assert.equal(bases[0], ff.FFMPEG_CNB_BASE)
  assert.equal(bases[1], 'https://v4.gh-proxy.org/https://github.com/ChenJun25/dsh-console-hm/releases/download/ffmpeg-2026-11-09')
  assert.equal(bases[2], 'https://gh-proxy.com/https://github.com/ChenJun25/dsh-console-hm/releases/download/ffmpeg-2026-11-09')
  assert.equal(bases.some((b) => b.indexOf('ghfast.top') >= 0), false, 'ghfast.top 已淘汰（本机 000 连不上）')
  assert.equal(bases.some((b) => b.indexOf('aliyuncs.com') >= 0), false, '🔴 OSS 已整档退场，不许再出现')
  assert.equal(bases.some((b) => b.indexOf('gaoshou25.cn') >= 0), false, '本服必须彻底退场')
  assert.equal(bases.some((b) => b.indexOf('r2.dshconsole.pw') >= 0), false, 'R2 已退出选路')
  assert.equal(bases.some((b) => /^https:\/\/github\.com\//.test(b)), false, '🔴 不许直连 github.com')
})

test('manualSourcePlan：手动点按钮一律全量回退，不再有 OSS 跳过逻辑', () => {
  const p1 = dg.manualSourcePlan(1)
  assert.equal(p1.ids, null)
  assert.equal(dg.manualSourcePlan(9).ids, null)
  assert.equal(Object.prototype.hasOwnProperty.call(dg.manualSourcePlan(1), 'skipOss'), false, 'skipOss 必须随 OSS 一起删掉')
})

test('🔴 回归：CNB 清单 500 必须继续落到下一档（旧代码在这里 return 整条失败）', async () => {
  const dir = tmpDir()
  const f = fakeFetch({ cnb: { manifest: 500 } })
  const r = await ff.ensureFfmpeg({ dir: dir, forceDownload: true, auto: false, fetch: f, log: () => { } })
  assert.equal(f.calls.length > 2, true, '不许只打第一档两条就收工：' + f.calls.join(','))
  assert.equal(f.calls.some((u) => u.indexOf('v4.gh-proxy.org') >= 0), true, '必须试过第二档镜像：' + f.calls.join(','))

  assert.equal(r.ok, false)
  assert.equal(r.reason, 'unzip')
})

test('三档全挂：返回最后一档的 lastFail，且三档都试过', async () => {
  const dir = tmpDir()
  const f = fakeFetch({ cnb: { file: 500 }, v4ghproxyorg: { file: 503 }, ghproxy: { file: 502 } })
  const r = await ff.ensureFfmpeg({ dir: dir, forceDownload: true, auto: false, fetch: f, log: () => { } })
  assert.equal(r.ok, false)
  assert.equal(r.reason, 'download-http')
  assert.match(String(r.error), /HTTP 502/)
  assert.equal(f.calls.length, 6, '三档各一次清单 + 一次文件：' + f.calls.join(','))
  assert.equal(fs.existsSync(path.join(dir, 'download.zip')), false, '失败必须把半截包删掉')
})

test('429 限流：原样照搬服务端 error 文案，不再只甩状态码', async () => {
  const dir = tmpDir()

  const body = '{"ok": false, "error": "下载太频繁，请 20 秒后再试", "reason": "ip-gap"}'
  const f = fakeFetch({ cnb: { file: 429, body: body }, v4ghproxyorg: { file: 429, body: body }, ghproxy: { file: 429, body: body } })
  const r = await ff.ensureFfmpeg({ dir: dir, forceDownload: true, auto: false, fetch: f, log: () => { } })
  assert.equal(r.reason, 'download-http')
  assert.match(String(r.error), /请 20 秒后再试/)
  assert.equal(String(r.error).indexOf('ip-gap'), -1, '不许把内部 reason 漏给用户')
})

test('429 但 body 不是 JSON：按 reason 关键词兜底翻人话', async () => {
  const dir = tmpDir()
  const body = '<html>429 ip-day too many</html>'
  const f = fakeFetch({ cnb: { file: 429, body: body }, v4ghproxyorg: { file: 429, body: body }, ghproxy: { file: 429, body: body } })
  const r = await ff.ensureFfmpeg({ dir: dir, forceDownload: true, auto: false, fetch: f, log: () => { } })
  assert.equal(r.reason, 'download-http')
  assert.match(String(r.error), /下载次数已用完/)
})

test('第 2158 节：清单地址第一档是 CNB，兜底常量仍指向 v4 镜像', () => {
  assert.equal(ff.FFMPEG_MANIFEST_URL.indexOf('https://v4.gh-proxy.org/') === 0, true, ff.FFMPEG_MANIFEST_URL)
  assert.deepEqual(ff.ffmpegManifestUrlsNow(null), [
    'https://cnb.cool/dshconsole/download/-/releases/download/ffmpeg-2026-11-14/manifest.json',
    'https://v4.gh-proxy.org/https://github.com/ChenJun25/dsh-console-hm/releases/download/ffmpeg-2026-11-09/manifest.json',
    'https://gh-proxy.com/https://github.com/ChenJun25/dsh-console-hm/releases/download/ffmpeg-2026-11-09/manifest.json'
  ])
})
