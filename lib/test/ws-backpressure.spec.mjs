
import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import crypto from 'node:crypto'
import { acceptWebSocket } from '../websocket.js'

const KEY = crypto.randomBytes(16).toString('base64')

async function pair() {
  const srv = net.createServer()
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  const client = net.connect({ host: '127.0.0.1', port })
  const server = await new Promise((r) => srv.once('connection', r))
  await new Promise((r) => client.once('connect', r))
  srv.close()
  return { client, server }
}

function upgradeReq() {
  return { headers: { upgrade: 'websocket', 'sec-websocket-key': KEY, 'sec-websocket-version': '13' }, socket: { remoteAddress: '127.0.0.1' } }
}

async function openWith(client, server, opts = {}) {
  const closed = new Promise((r) => {
    const h = acceptWebSocket(upgradeReq(), server, Buffer.alloc(0), {
      openFrames: opts.openFrames,
      onFrame: opts.onFrame,
      pingIntervalMs: opts.pingIntervalMs ?? 30,
      onClose: () => r('closed'),
    })
    opts.onHandle?.(h)
  })

  await new Promise((r) => client.once('data', r))
  return { closed }
}

function settledWithin(p, ms) {
  return Promise.race([
    p.then(() => true),
    new Promise((r) => setTimeout(() => r(false), ms)),
  ])
}

test('对端停止读取导致写背压时，连接不能被判死（改前会立刻断）', async () => {
  const { client, server } = await pair()
  let pushed = 0
  let releaseFrames = null
  const framesReady = new Promise((r) => { releaseFrames = r })

  const { closed } = await openWith(client, server, {
    pingIntervalMs: 100,
    openFrames: async function* () {
      await framesReady

      for (let i = 0; i < 10_000; i++) {
        pushed++
        yield { type: 'session/event', seq: i, blob: 'x'.repeat(60_000) }
      }
    },
  })

  client.pause()
  releaseFrames()
  await new Promise((r) => setTimeout(r, 600))

  assert.ok(pushed > 0, '应该已经开始推帧')
  assert.equal(await settledWithin(closed, 300), false,
    '背压期间连接必须活着（改前这里会因为 send 返回 false 而 break→close）')

  client.resume()
  await new Promise((r) => setTimeout(r, 400))
  assert.equal(await settledWithin(closed, 200), false, '恢复读取后连接仍应存活')

  try { server.destroy() } catch { }
  try { client.destroy() } catch { }
})

test('写队列长期排不空才判死（有 stall 上限，不会永远挂着）', async () => {
  const { client, server } = await pair()
  let releaseFrames = null
  const framesReady = new Promise((r) => { releaseFrames = r })

  const { closed } = await openWith(client, server, {
    pingIntervalMs: 50,
    openFrames: async function* () {
      await framesReady
      for (let i = 0; i < 100_000; i++) yield { type: 'x', blob: 'y'.repeat(60_000) }
    },
  })

  client.pause()
  releaseFrames()

  assert.equal(await settledWithin(closed, 800), false, '不该在 800ms 内被误判为死')

  try { server.destroy() } catch { }
  try { client.destroy() } catch { }
})

test('socket 真异常时仍然会关（改后不能把真死也放过）', async () => {
  const { client, server } = await pair()
  const { closed } = await openWith(client, server, {
    pingIntervalMs: 50,
    openFrames: async function* () { await new Promise(() => {}) },
  })

  server.destroy(new Error('boom'))
  assert.equal(await settledWithin(closed, 1000), true, '真异常必须关连接')
  try { client.destroy() } catch { }
})
