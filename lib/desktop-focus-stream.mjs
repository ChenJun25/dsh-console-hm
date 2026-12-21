import path from 'node:path'
import { pathToFileURL } from 'node:url'

const SERVICE_KEY = 'dshConsoleFocusStream'
const NAMESPACE = 'dshConsoleFocus'
const METHOD = 'follow'
export const DESKTOP_FOCUS_ENDPOINT = NAMESPACE + '/' + METHOD

function protocolCandidates() {
  const out = []
  const install = String(process.env.DSH_INSTALL_DIR || '').trim()
  if (install) out.push(path.resolve(install, '..', 'dsh-typert-protocol', 'lib', 'index.js'))
  const exeDir = path.dirname(String(process.execPath || ''))
  out.push(path.resolve(exeDir, 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-typert-protocol', 'lib', 'index.js'))
  out.push(path.resolve(exeDir, 'resources', 'app', 'node_modules', '@deepseek-ai', 'dsh-typert-protocol', 'lib', 'index.js'))
  return Array.from(new Set(out))
}

async function loadProtocol(log) {
  for (const file of protocolCandidates()) {
    try {
      const mod = await import(pathToFileURL(file).href)
      if (mod && typeof mod.TypertRemoteService === 'function' && typeof mod.Remote === 'function') return { mod, file }
    } catch (e) {
      try { log('[focus] 加载 Typert 协议失败（尝试下一个路径）：' + String((e && e.message) || e).slice(0, 160)) } catch (_) { }
    }
  }
  try {
    const mod = await import('@deepseek-ai/dsh-typert-protocol')
    if (mod && typeof mod.TypertRemoteService === 'function' && typeof mod.Remote === 'function') return { mod, file: '@deepseek-ai/dsh-typert-protocol' }
  } catch (e) { }
  return null
}

export async function createDesktopFocusStream(ctx, getFocus, log) {
  const loaded = await loadProtocol(log)
  if (!loaded) return null
  const { TypertRemoteService, Remote } = loaded.mod
  const waiters = new Set()
  let closedAll = false

  class DshConsoleFocusStream extends TypertRemoteService {
    constructor(c) {
      super(c, SERVICE_KEY, { namespace: NAMESPACE })
    }
    async *follow(signal) {
      const queue = []
      let wake = null
      let closed = false
      const push = (msg) => {
        if (closed) return
        queue.push(msg)
        if (wake) { const w = wake; wake = null; w() }
      }
      const stop = () => {
        closed = true
        if (wake) { const w = wake; wake = null; w() }
      }
      const ticket = { push, stop }
      waiters.add(ticket)
      if (signal) {
        if (signal.aborted) closed = true
        else signal.addEventListener('abort', stop, { once: true })
      }
      try {
        yield { type: 'snapshot', focus: getFocus() || null, at: Date.now() }
        while (!closed) {
          if (queue.length > 0) { yield queue.shift(); continue }
          await new Promise((resolve) => { wake = resolve; if (closed || (signal && signal.aborted)) resolve() })
          wake = null
        }
      } finally {
        waiters.delete(ticket)
        if (signal) { try { signal.removeEventListener('abort', stop) } catch (_) { } }
      }
    }
  }

  try {
    const initializers = []
    const decorate = Remote({ mode: 'stream' })
    decorate(DshConsoleFocusStream.prototype[METHOD], {
      kind: 'method',
      name: METHOD,
      static: false,
      private: false,
      addInitializer(fn) { initializers.push(fn) },
    })
    const fake = Object.create(DshConsoleFocusStream.prototype)
    for (const fn of initializers) fn.call(fake)
  } catch (e) {
    try { log('[focus] Typert 流标记失败：' + String((e && e.stack) || e).slice(0, 300)) } catch (_) { }
    return null
  }

  let service = null
  try {
    service = new DshConsoleFocusStream(ctx)
  } catch (e) {
    try { log('[focus] 注册 Typert 流服务失败：' + String((e && e.stack) || e).slice(0, 300)) } catch (_) { }
    return null
  }

  const dispose = () => {
    closedAll = true
    for (const w of Array.from(waiters)) { try { w.stop() } catch (_) { } }
    waiters.clear()
    try { if (service && service.ctx && typeof service.ctx.dispose === 'function') { /* ctx owns disposal */ } } catch (_) { }
  }

  return {
    service,
    endpoint: DESKTOP_FOCUS_ENDPOINT,
    source: loaded.file,
    broadcast(focus) {
      if (closedAll) return 0
      const msg = { type: 'focus', focus: focus || null, at: Date.now() }
      let n = 0
      for (const sub of Array.from(waiters)) { try { sub.push(msg); n += 1 } catch (_) { } }
      return n
    },
    subscriberCount() { return waiters.size },
    dispose,
  }
}
