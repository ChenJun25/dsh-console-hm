import os from 'node:os'
import { statfs } from 'node:fs/promises'
import { parse } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

let pending, cached, lastCpu
let refreshedAt = 0

function cpuTicks() {
  const list = os.cpus()
  let idle = 0, total = 0
  for (const { times } of list) {
    idle += times.idle
    total += times.user + times.nice + times.sys + times.irq + times.idle
  }
  return { idle, total, cores: list.length, at: Date.now() }
}

async function sample() {
  let start = lastCpu
  if (!start || Date.now() - start.at > 15000) {
    start = cpuTicks()
    await delay(220)
  }
  const end = lastCpu = cpuTicks()
  const uptimeS = Math.floor(os.uptime())
  const memoryTotalBytes = os.totalmem()
  const result = { cores: end.cores, uptimeS, bootMs: Date.now() - uptimeS * 1000,
    memoryTotalBytes, memoryUsedBytes: memoryTotalBytes - os.freemem() }
  if (end.cores === start.cores && end.total > start.total) {
    const busy = 1 - (end.idle - start.idle) / (end.total - start.total)
    result.cpuPercent = Math.max(0, Math.min(100, Math.round(busy * 1000) / 10))
  }
  try {
    const volume = process.platform === 'win32' ? parse(process.env.SystemRoot || process.execPath).root : '/'
    const disk = await statfs(volume)
    result.diskTotalBytes = disk.blocks * disk.bsize
    result.diskUsedBytes = (disk.blocks - disk.bfree) * disk.bsize
  } catch {                       }
  return result
}

export function hostStats() {
  if (cached && Date.now() - refreshedAt < 1500) return cached
  if (!pending) {
    pending = sample().then(value => {
      refreshedAt = Date.now()
      return (cached = value)
    }).catch(() => undefined).finally(() => { pending = undefined })
  }
  return pending
}
