
import test from 'node:test'
import assert from 'node:assert/strict'

const { fwJudge } = await import('../lan-server.mjs')

const profilesOn = () => ([
  { name: 'Domain', enabled: 1, defaultInbound: 4 },
  { name: 'Private', enabled: 1, defaultInbound: 4 },
  { name: 'Public', enabled: 1, defaultInbound: 4 }
])

test('有放行规则且覆盖当前位置：绿卡', () => {
  const out = fwJudge({
    exe: 'C:\\Apps\\DeepSeek Harness.exe',
    activeProfiles: ['Private'],
    profiles: profilesOn(),
    rules: [{ name: 'DeepSeek Harness', profile: 'Private' }]
  })
  assert.equal(out.ok, true)
  assert.equal(out.blocked, false)
  assert.deepEqual(out.blockedFor, [])
})

test('没有任何放行规则：红卡，且点名是哪个位置', () => {
  const out = fwJudge({
    exe: 'C:\\Apps\\DeepSeek Harness.exe',
    activeProfiles: ['Public'],
    profiles: profilesOn(),
    rules: []
  })
  assert.equal(out.ok, true)
  assert.equal(out.blocked, true)
  assert.deepEqual(out.blockedFor, ['Public'])
})

test('规则只覆盖 Private，机器在 Public：红卡（这是报告人遇到的场景）', () => {
  const out = fwJudge({
    activeProfiles: ['Public'],
    profiles: profilesOn(),
    rules: [{ name: 'DeepSeek Harness', profile: 'Private' }]
  })
  assert.equal(out.blocked, true)
  assert.deepEqual(out.blockedFor, ['Public'])
})

test('规则 Profile 是 Any：三个位置全覆盖', () => {
  const out = fwJudge({
    activeProfiles: ['Domain', 'Private', 'Public'],
    profiles: profilesOn(),
    rules: [{ name: 'DeepSeek Harness', profile: 'Any' }]
  })
  assert.equal(out.blocked, false)
  assert.deepEqual(out.blockedFor, [])
})

test('规则 Profile 是 All：同样算覆盖', () => {
  const out = fwJudge({
    activeProfiles: ['Public'],
    profiles: profilesOn(),
    rules: [{ name: 'DeepSeek Harness', profile: 'All' }]
  })
  assert.equal(out.blocked, false)
})

test('profile 没开：不判红（防火墙关着不该说被挡）', () => {
  const out = fwJudge({
    activeProfiles: ['Public'],
    profiles: [
      { name: 'Domain', enabled: 0, defaultInbound: 0 },
      { name: 'Private', enabled: 0, defaultInbound: 0 },
      { name: 'Public', enabled: 0, defaultInbound: 0 }
    ],
    rules: []
  })
  assert.equal(out.ok, true)
  assert.equal(out.blocked, false)
})

test('默认入站动作本来就是 Allow（枚举 2）：不判红', () => {
  const out = fwJudge({
    activeProfiles: ['Private'],
    profiles: [
      { name: 'Domain', enabled: 1, defaultInbound: 4 },
      { name: 'Private', enabled: 1, defaultInbound: 2 },
      { name: 'Public', enabled: 1, defaultInbound: 4 }
    ],
    rules: []
  })
  assert.equal(out.ok, true)
  assert.equal(out.blocked, false)
})

test('默认入站是 NotConfigured（枚举 0）：入站方向等同 Block，要判红', () => {
  const out = fwJudge({
    activeProfiles: ['Public'],
    profiles: [{ name: 'Public', enabled: 1, defaultInbound: 0 }],
    rules: []
  })
  assert.equal(out.ok, true)
  assert.equal(out.blocked, true)
})

test('只判当前生效的位置：Private 没规则但机器在 Public，不算红', () => {
  const out = fwJudge({
    activeProfiles: ['Public'],
    profiles: profilesOn(),
    rules: [{ name: 'DeepSeek Harness', profile: 'Public' }]
  })
  assert.equal(out.blocked, false)
})

test('🔴 profile 表为空：ok:false（读不到），绝不判红', () => {
  const out = fwJudge({ activeProfiles: ['Public'], profiles: [], rules: [] })
  assert.equal(out.ok, false)
  assert.equal(out.blocked, false)
  assert.equal(out.error, 'empty-profiles')
})

test('ConvertTo-Json 单元素返回对象：能归一化成数组', () => {
  const out = fwJudge({
    exe: 'C:\\Apps\\DeepSeek Harness.exe',
    activeProfiles: 'Public',
    profiles: { name: 'Public', enabled: 1, defaultInbound: 4 },
    rules: { name: 'DeepSeek Harness', profile: 'Public' }
  })
  assert.equal(out.ok, true)
  assert.equal(out.blocked, false)
  assert.deepEqual(out.activeProfiles, ['Public'])
  assert.equal(out.rules.length, 1)
})

test('规则列表为空对象/空串：不炸，按无规则算', () => {
  const out = fwJudge({
    activeProfiles: ['Public'],
    profiles: profilesOn(),
    rules: null
  })
  assert.equal(out.ok, true)
  assert.equal(out.blocked, true)
})

test('probe 输出完全为空：ok:false，不判红', () => {
  const out = fwJudge({})
  assert.equal(out.ok, false)
  assert.equal(out.blocked, false)
})

test('当前位置在 profile 表里找不到：跳过，不误判', () => {
  const out = fwJudge({
    activeProfiles: ['Public'],
    profiles: [{ name: 'Private', enabled: 1, defaultInbound: 1 }],
    rules: []
  })
  assert.equal(out.ok, true)
  assert.equal(out.blocked, false)
})