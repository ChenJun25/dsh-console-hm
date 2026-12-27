import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

test('侧栏随插槽注册和清理，不依赖插件管理服务', () => {
  let bundle
  const window = { __ModuleLoader__: { load(value) { bundle = value } } }
  runInNewContext(readFileSync(new URL('../client.js', import.meta.url), 'utf8'), { window })
  // No component rendering or network requests are needed to exercise apply().
  const client = bundle.factory(() => ({ jsx: () => null, jsxs: () => null }))
  const hooks = []
  const active = new Set()
  client.apply({
    slots: {
      entries: () => [],
      inject(name, callback) {
        if (name === 'sidebar.footer.action') hooks.push(callback)
      },
      register(spec, component) {
        assert.equal(spec.name, 'sidebar.footer.action')
        assert.equal(spec.id, 'dsh-console')
        assert.equal(typeof component, 'function')
        active.add(spec)
        return () => active.delete(spec)
      },
    },
  })
  assert.equal(active.size, 0)
  assert.equal(hooks.length, 1)
  for (let cycle = 0; cycle < 2; cycle++) {
    const dispose = hooks[0]()
    assert.equal(active.size, 1)
    dispose()
    assert.equal(active.size, 0)
  }
})
