import assert from 'node:assert/strict'
import { normalizeAddrIp, addrPrefix, ipOfUrl, orderAddrs, lanAddresses } from '../lib/lan-server.mjs'

let n = 0
const ok = (t) => { n++; console.log('  ok - ' + t) }
const section = (t) => console.log('\n' + t)

section('normalizeAddrIp')

assert.equal(normalizeAddrIp('192.168.31.183'), '192.168.31.183')
assert.equal(normalizeAddrIp('::ffff:192.168.31.183'), '192.168.31.183')
assert.equal(normalizeAddrIp('fe80::1%12'), '')
assert.equal(normalizeAddrIp('  10.0.0.5  '), '10.0.0.5')
assert.equal(normalizeAddrIp('192.168.31.256'), '')
assert.equal(normalizeAddrIp('192.168.31'), '')
assert.equal(normalizeAddrIp(''), '')
assert.equal(normalizeAddrIp(null), '')
assert.equal(normalizeAddrIp('abc.def.ghi.jkl'), '')
ok('只认合法 IPv4，::ffff: 前缀与 %zone 后缀都剥掉')

section('addrPrefix')

assert.equal(addrPrefix('192.168.31.183'), '192.168.31')
assert.equal(addrPrefix('::ffff:10.0.0.5'), '10.0.0')
assert.equal(addrPrefix('nope'), '')
ok('网段键只留前 3 段（换 DHCP 地址仍同网段）')

section('ipOfUrl')

assert.equal(ipOfUrl('http://192.168.31.183:8899/dsh-console'), '192.168.31.183')
assert.equal(ipOfUrl('https://10.0.0.5/dsh-console'), '10.0.0.5')
assert.equal(ipOfUrl('192.168.31.183:8899'), '192.168.31.183')
assert.equal(ipOfUrl('192.168.31.183'), '192.168.31.183')
assert.equal(ipOfUrl('http://example.com:8899/x'), '')
assert.equal(ipOfUrl(''), '')
ok('能从 URL / host:port / 裸 IP 抠出 IP，域名回空')

section('orderAddrs')

const A = { name: 'eth0', address: '192.168.31.183' }
const B = { name: 'eth1', address: '192.168.56.1' }
const C = { name: 'eth2', address: '10.8.0.2' }
const base = [A, B, C]

{
  const out = orderAddrs(base, '10.8.0.2', '')
  assert.deepEqual(out.map((x) => x.address), ['10.8.0.2', '192.168.31.183', '192.168.56.1'])
  assert.deepEqual(base.map((x) => x.address), ['192.168.31.183', '192.168.56.1', '10.8.0.2'])
  ok('preferred 命中 ⇒ 置顶，且不改入参')
}

{
  const out = orderAddrs(base, '', '192.168.56')
  assert.deepEqual(out.map((x) => x.address), ['192.168.56.1', '192.168.31.183', '10.8.0.2'])
  ok('没 pin 时按最近手机来源网段置顶')
}

{
  const out = orderAddrs(base, '172.20.0.9', '10.8.0')
  assert.deepEqual(out.map((x) => x.address), ['10.8.0.2', '192.168.31.183', '192.168.56.1'])
  ok('pin 的网卡不在了 ⇒ 自动失效，退回最近来源网段')
}

{
  const out = orderAddrs(base, '', '')
  assert.deepEqual(out.map((x) => x.address), ['192.168.31.183', '192.168.56.1', '10.8.0.2'])
  ok('什么都没配 ⇒ 保持原序（老行为不变）')
}

{
  const out = orderAddrs(base, '192.168.31.183', '192.168.56')
  assert.deepEqual(out.map((x) => x.address), ['192.168.31.183', '192.168.56.1', '10.8.0.2'])
  ok('pin 优先于 recent')
}

{
  const out = orderAddrs([], '192.168.31.183', '192.168.31')
  assert.deepEqual(out, [])
  assert.deepEqual(orderAddrs(null, 'x', 'y'), [])
  ok('空列表 / 非数组不炸')
}

section('lanAddresses 兜底')

{
  const list = lanAddresses()
  assert.ok(Array.isArray(list))
  assert.ok(list.every((a) => /^\d{1,3}(\.\d{1,3}){3}$/.test(a.address)))
  ok('lanAddresses 仍返回 { name, address } 数组（过滤后为空要回退全量）')
}

console.log('\n全部通过 ✓ ' + n + ' 项')
