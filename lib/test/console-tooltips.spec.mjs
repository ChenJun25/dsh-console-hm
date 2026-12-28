import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

// Exercise the Web factory without a browser, network, or running DSH instance.
function load(native) {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let factory
  const loader = { load: module => { factory = module.factory } }
  vm.runInNewContext(source.replace('return module.exports;', 'return { IconBtn, LinksRow };'), {
    window: { __ModuleLoader__: loader },
  })
  const jsx = (type, props, key) => ({ type, props, key })
  return factory(id => {
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx }
    if (id === 'react') return {
      useState: initial => [initial, () => {}], useEffect() {},
      useCallback: fn => fn, useRef: current => ({ current }),
    }
    if (native && id === '@deepseek-ai/dsh-client-ui-primitives/client') return { Tooltip: 'Tooltip' }
    throw new Error(`Unavailable module: ${id}`)
  })
}

test('native tooltip preserves the button, label and click handler without a second title', () => {
  const { IconBtn } = load(true)
  const onClick = () => {}
  const tip = IconBtn({ title: 'Copy', onClick })
  assert.equal(tip.type, 'Tooltip')
  assert.equal(tip.props.label, 'Copy')
  assert.equal(tip.props.portal, true)
  const button = tip.props.children
  assert.equal(button.type, 'button')
  assert.equal(button.props.title, undefined)
  assert.equal(button.props['aria-label'], 'Copy')
  assert.equal(button.props.onClick, onClick)
  assert.equal(IconBtn({}).props.disabled, true)
})

test('older hosts keep browser titles', () => {
  const button = load(false).IconBtn({ title: 'Copy' })
  assert.equal(button.type, 'button')
  assert.equal(button.props.title, 'Copy')
})

function* walk(node) {
  if (Array.isArray(node)) { for (const child of node) yield* walk(child) }
  else if (node?.props) { yield node; yield* walk(node.props.children) }
}

test('multi-adapter address choices keep their keys and expose keyboard actions', () => {
  const { LinksRow } = load(true)
  const state = {
    ports: ['http://192.0.2.1:1234', 'http://192.0.2.2:1234'],
    addr: { preferred: '192.0.2.2', mode: 'pinned' },
  }
  const nodes = [...walk(LinksRow({ state }))]
  const keyed = nodes.filter(n => n.type === 'Tooltip' && n.key)
  assert.deepEqual(keyed.map(n => n.key), ['192.0.2.1:1234', '192.0.2.2:1234'])
  const buttons = nodes.filter(n => n.type === 'button')
  const choices = buttons.filter(n => 'aria-pressed' in n.props)
  assert.deepEqual(choices.map(n => n.props['aria-pressed']), [false, true])
  assert.ok(buttons.some(n => n.props['aria-label'] === 'addr.copy 192.0.2.2:1234'))
  assert.ok(buttons.some(n => n.props.children === 'addr.resetAuto'))
})
