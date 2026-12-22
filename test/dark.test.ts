// Reading at night: the colours of a plain mail turned over (node --test test/)
import test from 'node:test'
import assert from 'node:assert/strict'
import { NIGHT, contrast, lift, nightCss } from '../src/renderer/darkMail.ts'

test('every colour of words reads on the dark page', () => {
  for (const c of ['#000', 'black', 'windowtext', '#1a1a1a', '#666', '#0563C1', '#00f', 'navy', '#c00000', 'rgb(31, 73, 125)', 'green', '#6d5dfc'])
    assert.ok(contrast(lift(c)!, NIGHT) >= 4.5, `${c} -> ${lift(c)}`)
})
test('light colours stay, what is no colour is left alone', () => {
  assert.equal(lift('#ffffff'), '#ffffff')
  assert.equal(lift('inherit'), null)
})
test('a style: words lifted, white backgrounds gone, the rest untouched', () => {
  const out = nightCss('margin:0;background-color:#fff;color:#000;border-color:#000')
  assert.ok(!/background/.test(out) && /margin:0/.test(out) && /border-color:#000/.test(out) && !/;color:#000/.test(out))
})
