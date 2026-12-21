import test from 'node:test'
import assert from 'node:assert/strict'
import { startLanServer } from '../lan-server.mjs'

const HOST_NAME = '高手'
const IOS_SID = 'XDELKWG7YJ22FGL'
const HOST_SID = 'SKN86NM2HNE9A2H'

function fakeCloud() {
  return {
    base: 'https://gaoshou25.cn/api/cloud',
    snapshot: () => ({
      nodeId: 'node-host-1', shortId: HOST_SID,
      vipExpireMs: 0, proExpireMs: 0,
      bound: { uid: 'apple:host-uid', name: HOST_NAME, avatar: '' },
    }),
  }
}

function iosRow() {
  return {
    deviceId: 'mp-ios', model: 'iPhone', name: 'iPhone',
    pairedAt: 1, lastSeen: 2, online: true,
    uid: 'ios-device-uid', cloudUid: 'apple:host-uid', pubId: HOST_SID,
    account: HOST_NAME, nickName: HOST_NAME,
    accountUid: 'apple:001368.ef79c9d7b9a44ef294e58e7de6df19ac.1554',
    accountShortId: IOS_SID, accountName: '',
  }
}

function fakeStore(row) {
  const one = row || iosRow()
  return {
    list: () => [one],
    touch: () => true,
  }
}

function serveWith(store) {
  const srv = startLanServer({
    port: 0, allowShift: true, log: () => {},
    getToken: () => 'TOK',
    getInfo: () => ({ name: '我的电脑', nodeId: 'dsh-console', host: 'h', dshOk: true,
      dshError: '', version: '9.9.9', agentPreset: 'ptc', agentPresetAvailable: true }),
    listSessions: async () => [],
    cloud: fakeCloud(),
  })
  srv.setMp({ store: store })
  return srv
}

test('① 账号级条目（iOS）不许被宿主机账号名兜底：account 必须是空串，等前端用云端真名补', () => {
  const srv = serveWith(fakeStore())
  const pv = srv.payView()
  const ios = (pv.accounts || []).filter((x) => String(x.shortId || x.nodeId) === IOS_SID)
  assert.equal(ios.length, 1, 'iOS 那条必须在切换列表里（否则切换按钮都出不来）')
  assert.equal(ios[0].account, '', '🔴 名字不许是宿主机名「高手」——用户看到的就是这个 bug')
  assert.equal(ios[0].platform, 'ios', '平台标签仍按 uid 前缀判')
})

test('② 手机自报了 accountName ⇒ 原样用它（自报优先，不许被改写成别的）', () => {
  const st = fakeStore()
  const rows = st.list()
  rows[0].accountName = '橙子'
  const srv = serveWith(st)
  const pv = srv.payView()
  const ios = (pv.accounts || []).filter((x) => String(x.shortId || x.nodeId) === IOS_SID)
  assert.equal(ios[0].account, '橙子')
})

test('③ 本机那条仍然用本机账号名（只有账号级条目才禁兜底，别把本机名也一起丢了）', () => {
  const srv = serveWith(fakeStore())
  const pv = srv.payView()
  assert.equal(pv.account, HOST_NAME, '面板自带的 account 就是本机名')
  const host = (pv.accounts || []).filter((x) => String(x.shortId || x.nodeId) === HOST_SID)
  assert.equal(host.length, 1)
  assert.equal(host[0].account, HOST_NAME, '本机条目照旧显示本机账号名')
})
