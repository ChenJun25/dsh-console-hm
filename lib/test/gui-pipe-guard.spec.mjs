import assert from 'node:assert/strict'
import { test } from 'node:test'
import http from 'node:http'
import net from 'node:net'
import { PassThrough } from 'node:stream'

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
  try { src.pipe(res) } catch (e) { try { res.destroy() } catch (x) { } }
}

function failOrDestroy(res, code, obj) {
  try {
    if (res.headersSent || res.writableEnded) { res.destroy(); return }
  } catch (e) { }
  try {
    const raw = JSON.stringify(obj)
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' })
    res.end(raw)
  } catch (e) { try { res.destroy() } catch (x) { } }
}

function startServer(guarded, onUpstreamWrite) {
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream' })
    const src = new PassThrough()
    if (guarded) safePipe(src, res)
    else src.pipe(res)
    src.write(Buffer.alloc(256, 65))
    setTimeout(() => {

      if (guarded) failOrDestroy(res, 502, { ok: false, error: '桌面 GUI 不通' })
      else { try { res.writeHead(502); res.end(JSON.stringify({ ok: false })) } catch (e) { } }

      setTimeout(() => {
        let threw = null
        try { src.write(Buffer.alloc(256, 66)) } catch (e) { threw = e }
        if (onUpstreamWrite) onUpstreamWrite(threw)
      }, 60)
    }, 150)
  })
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, port: srv.address().port })))
}

function connect(port) {
  return new Promise((resolve) => {
    const sock = net.connect(port, '127.0.0.1', () => {
      sock.write('GET /gui/ HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
    })
    sock.on('data', () => { })
    sock.on('error', () => { })
    setTimeout(() => { try { sock.destroy() } catch (e) { } resolve() }, 600)
  })
}

test('第2297节 · safePipe：res 一 close 就 unpipe + destroy 源流，且重复触发只执行一次', async () => {
  const src = new PassThrough()
  const hooks = {}
  let destroyed = 0
  const res = {
    once: (evt, fn) => { hooks[evt] = fn },
    removeListener: () => {},
    write: () => true, end: () => {}, destroy: () => {},
    writableEnded: false, headersSent: true,
  }
  safePipe(src, res)
  assert.equal(typeof hooks.close, 'function', '必须挂上 close 守卫')
  assert.equal(typeof hooks.finish, 'function', '必须挂上 finish 守卫')
  const origDestroy = src.destroy.bind(src)
  src.destroy = () => { destroyed += 1; return origDestroy() }

  hooks.close()
  assert.equal(destroyed, 1, 'close 时必须 destroy 源流一次')
  assert.equal(src.destroyed, true, '源流应已销毁')
  hooks.finish()
  assert.equal(destroyed, 1, 'finish 再触发也不许重复 destroy（done 闸门）')
})

test('第2297节 · failOrDestroy：头已发出 ⇒ 只 destroy，绝不写第二次', async () => {
  let wrote = 0, destroyed = false
  const res = {
    headersSent: true, writableEnded: false,
    writeHead: () => { wrote++ }, end: () => { wrote++ }, destroy: () => { destroyed = true },
  }
  failOrDestroy(res, 502, { ok: false })
  assert.equal(wrote, 0, '已开流时一个字节都不许再写')
  assert.equal(destroyed, true, '只能 destroy')
})

test('第2297节 · failOrDestroy：头没发出 ⇒ 正常回 JSON 502', async () => {
  let code = 0, body = ''
  const res = {
    headersSent: false, writableEnded: false,
    writeHead: (c) => { code = c }, end: (x) => { body = String(x) }, destroy: () => {},
  }
  failOrDestroy(res, 502, { ok: false, error: '桌面 GUI 不通' })
  assert.equal(code, 502)
  assert.equal(JSON.parse(body).error, '桌面 GUI 不通')
})

test('第2297节 · 真 socket：safePipe 下反复断流，进程不抛异常', async () => {
  let crashed = null
  const onErr = (e) => { crashed = e }
  process.once('uncaughtException', onErr)
  const { srv, port } = await startServer(true)
  for (let i = 0; i < 3; i++) await connect(port)
  await new Promise((r) => setTimeout(r, 500))
  process.removeListener('uncaughtException', onErr)
  srv.close()
  assert.equal(crashed, null, 'safePipe 后绝不许再抛，实际=' + (crashed && (crashed.code || crashed.message)))
})