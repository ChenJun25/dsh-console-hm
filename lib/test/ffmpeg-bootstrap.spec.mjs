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
const GATE_FILE = path.join(tmpDir(), 'dl-gate.json')
process.env.DSH_DL_GATE_FILE = GATE_FILE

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
    const srcId = u.indexOf('aliyuncs.com') >= 0
      ? 'oss'
      : (u.indexOf('cnb.cool') >= 0
        ? 'cnb'
        : (u.indexOf('v4.gh-proxy.org') >= 0 ? 'v4ghproxyorg' : 'ghproxy'))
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

function resetGate() {
  try { fs.writeFileSync(GATE_FILE, '{}') } catch (_) { }
}

test('源顺序常量：cnb → v4ghproxyorg → ghproxy → oss（R2 与本服已退场，GitHub 一律走镜像前缀）', () => {
  assert.deepEqual(ff.FFMPEG_MIRROR_BASES.map((b) => b.id), ['cnb', 'v4ghproxyorg', 'ghproxy', 'oss'])
  const bases = ff.FFMPEG_MIRROR_BASES.map((b) => b.base)

  assert.equal(bases[0], 'https://cnb.cool/dshconsole/download/-/releases/download/ffmpeg-2026-11-14')
  assert.equal(bases[0], ff.FFMPEG_CNB_BASE)
  assert.equal(bases[1], 'https://v4.gh-proxy.org/https://github.com/ChenJun25/dsh-console-hm/releases/download/ffmpeg-2026-11-09')
  assert.equal(bases[2], 'https://gh-proxy.com/https://github.com/ChenJun25/dsh-console-hm/releases/download/ffmpeg-2026-11-09')
  assert.equal(bases.some((b) => b.indexOf('ghfast.top') >= 0), false, 'ghfast.top 已淘汰（本机 000 连不上）')
  assert.equal(bases[3], 'https://dsh-bin.oss-cn-hangzhou.aliyuncs.com/ffmpeg', 'OSS 只能排最后兜底')
  assert.equal(bases.some((b) => b.indexOf('gaoshou25.cn') >= 0), false, '本服必须彻底退场')
  assert.equal(bases.some((b) => b.indexOf('r2.dshconsole.pw') >= 0), false, 'R2 已退出选路')
  assert.equal(bases.some((b) => /^https:\/\/github\.com\//.test(b)), false, '🔴 不许直连 github.com')
})

test('manualSourcePlan：手动点按钮一律全量回退，OSS 用默认值就要参与', () => {
  const p1 = dg.manualSourcePlan(1)
  assert.equal(p1.ids, null)
  assert.equal(p1.skipOss, false, '默认有 OSS 地址 ⇒ 不该跳过 OSS')
  assert.equal(dg.manualSourcePlan(9).ids, null)
  assert.equal(dg.manualSourcePlan(1, { ossBase: '' }).skipOss, true, '显式不给 OSS 地址才跳过')
  assert.equal(typeof dg.pickBases, 'function')
  const picked = dg.pickBases([{ id: 'ghproxy', base: 'https://gh-proxy.com/x' }, { id: 'x', base: '' }], { ids: null })
  assert.deepEqual(picked, [{ id: 'ghproxy', base: 'https://gh-proxy.com/x' }], '空 base 必须丢掉')
  assert.deepEqual(
    dg.pickBases([{ id: 'ghproxy', base: 'a' }, { id: 'oss', base: 'b' }], { ids: null, skipOss: true }).map((b) => b.id),
    ['ghproxy'], 'skipOss 必须真的把 OSS 摘掉')
})

test('🔴 回归：CNB 清单 500 必须继续落到下一档（旧代码在这里 return 整条失败）', async () => {
  resetGate()
  const dir = tmpDir()
  const f = fakeFetch({ cnb: { manifest: 500 } })
  const r = await ff.ensureFfmpeg({ dir: dir, forceDownload: true, auto: false, fetch: f, log: () => { } })
  assert.equal(f.calls.length > 2, true, '不许只打第一档两条就收工：' + f.calls.join(','))
  assert.equal(f.calls.some((u) => u.indexOf('v4.gh-proxy.org') >= 0), true, '必须试过第二档镜像：' + f.calls.join(','))

  assert.equal(r.ok, false)
  assert.equal(r.reason, 'unzip')
})

test('🔴 回归：两个镜像的文件都 500，必须落到 OSS 并下载成功', async () => {
  resetGate()
  const dir = tmpDir()
  const f = fakeFetch({ cnb: { file: 500 }, ghproxy: { file: 500 }, v4ghproxyorg: { file: 500 } })
  const r = await ff.ensureFfmpeg({ dir: dir, forceDownload: true, auto: false, fetch: f, log: () => { } })
  assert.equal(f.calls.some((u) => u.indexOf('aliyuncs.com') >= 0 && u.indexOf('manifest.json') < 0), true,
    '必须真的从 OSS 下过包：' + f.calls.join(','))
  assert.equal(r.reason, 'unzip')
})

test('🔴 OSS 闸门：当天额度用完时 OSS 档必须被静默跳过，不会白打一次请求', async () => {
  const dir = tmpDir()
  resetGate()

  for (let i = 0; i < 3; i++) dg.ossGateCommit(0)
  assert.equal(dg.ossGateCheck().ok, false, '三次之后闸门必须关上')
  const f = fakeFetch({ cnb: { file: 500 }, ghproxy: { file: 500 }, v4ghproxyorg: { file: 500 } })
  const r = await ff.ensureFfmpeg({ dir: dir, forceDownload: true, auto: false, fetch: f, log: () => { } })
  assert.equal(f.calls.some((u) => u.indexOf('aliyuncs.com') >= 0), false, '闸门拦下时一条 OSS 请求都不许发：' + f.calls.join(','))
  assert.equal(r.ok, false)
  resetGate()
})

test('四档全挂：返回最后一档的 lastFail，且四档都试过', async () => {
  resetGate()
  const dir = tmpDir()
  const f = fakeFetch({ cnb: { file: 500 }, ghproxy: { file: 500 }, v4ghproxyorg: { file: 503 }, oss: { file: 502 } })
  const r = await ff.ensureFfmpeg({ dir: dir, forceDownload: true, auto: false, fetch: f, log: () => { } })
  assert.equal(r.ok, false)
  assert.equal(r.reason, 'download-http')
  assert.match(String(r.error), /HTTP 502/)
  assert.equal(f.calls.length, 8, '四档各一次清单 + 一次文件：' + f.calls.join(','))
  assert.equal(fs.existsSync(path.join(dir, 'download.zip')), false, '失败必须把半截包删掉')
})

test('429 限流：原样照搬服务端 error 文案，不再只甩状态码', async () => {
  resetGate()
  const dir = tmpDir()

  const body = '{"ok": false, "error": "下载太频繁，请 20 秒后再试", "reason": "ip-gap"}'
  const f = fakeFetch({ cnb: { file: 429, body: body }, ghproxy: { file: 429, body: body }, v4ghproxyorg: { file: 429, body: body }, oss: { file: 429, body: body } })
  const r = await ff.ensureFfmpeg({ dir: dir, forceDownload: true, auto: false, fetch: f, log: () => { } })
  assert.equal(r.reason, 'download-http')
  assert.match(String(r.error), /请 20 秒后再试/)
  assert.equal(String(r.error).indexOf('ip-gap'), -1, '不许把内部 reason 漏给用户')
})

test('429 但 body 不是 JSON：按 reason 关键词兜底翻人话', async () => {
  resetGate()
  const dir = tmpDir()
  const body = '<html>429 ip-day too many</html>'
  const f = fakeFetch({ cnb: { file: 429, body: body }, ghproxy: { file: 429, body: body }, v4ghproxyorg: { file: 429, body: body }, oss: { file: 429, body: body } })
  const r = await ff.ensureFfmpeg({ dir: dir, forceDownload: true, auto: false, fetch: f, log: () => { } })
  assert.equal(r.reason, 'download-http')
  assert.match(String(r.error), /下载次数已用完/)
})

test('🔴 第 1746 节：OSS 闸门整套回来了（三档额度 + 状态可读）', () => {
  assert.equal(dg.OSS_MAX_PER_DAY, 3)
  assert.equal(dg.OSS_MIN_INTERVAL_MS, 10 * 60 * 1000)
  assert.equal(dg.OSS_MAX_BYTES_PER_DAY, 200 * 1024 * 1024)
  for (const k of ['ossGateCheck', 'ossGateCommit', 'ossGateState']) {
    assert.equal(typeof dg[k], 'function', k + ' 必须是函数')
  }
})

test('第 2158 节：清单地址第一档是 CNB，兜底常量仍指向 v4 镜像', () => {
  assert.equal(ff.FFMPEG_MANIFEST_URL.indexOf('https://v4.gh-proxy.org/') === 0, true, ff.FFMPEG_MANIFEST_URL)
  assert.deepEqual(ff.ffmpegManifestUrlsNow(null), [
    'https://cnb.cool/dshconsole/download/-/releases/download/ffmpeg-2026-11-14/manifest.json',
    'https://v4.gh-proxy.org/https://github.com/ChenJun25/dsh-console-hm/releases/download/ffmpeg-2026-11-09/manifest.json',
    'https://gh-proxy.com/https://github.com/ChenJun25/dsh-console-hm/releases/download/ffmpeg-2026-11-09/manifest.json',
    'https://dsh-bin.oss-cn-hangzhou.aliyuncs.com/ffmpeg/manifest.json'
  ])
})
