import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import theme from './theme.json' with { type: 'json' }

// These pairs are opaque in the palette. Translucent rows and keyboard
// highlights also need to be checked on their actual rendered backgrounds.
function luminance(hex: string): number {
  assert.match(hex, /^#[0-9a-f]{6}$/i)
  function linear(offset: number): number {
    const c = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5)
}

for (const [mode, colors] of Object.entries({ light: theme.colors, dark: theme.variants.dark })) {
  test(`${mode} keeps contrast for text, actions and focus on their intended surfaces`, () => {
    const pairs = [
      ['textMuted', 'canvas', 4.5],
      ['secondaryLabel', 'canvas', 4.5],
      ['placeholder', 'canvas', 4.5],
      ['mutedForeground', 'muted', 4.5],
      ['sidebarMutedForeground', 'sidebar', 4.5],
      ['accentForeground', 'accent', 4.5],
      ['errorForeground', 'errorSurface', 4.5],
      ['warningForeground', 'warningSurface', 4.5],
      ['terminalForeground', 'terminalBackground', 4.5],
      ['focus', 'canvas', 3],
    ] as const
    for (const [fg, bg, minimum] of pairs) {
      const a = luminance(colors[fg])
      const b = luminance(colors[bg])
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      assert.ok(ratio >= minimum, `${fg} on ${bg} has contrast ${ratio.toFixed(3)}, expected >= ${minimum}`)
    }
  })
}

test('builds an importable theme and checks the artifact without writing', t => {
  const dir = mkdtempSync(join(tmpdir(), 't3-macos-liquid-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const src = join(dir, 'src', 't3-macos-liquid')
  const dist = join(dir, 'themes', 't3-macos-liquid.json')
  mkdirSync(src, { recursive: true })
  mkdirSync(join(dir, 'themes'))
  const script = join(src, 'build.mts')
  copyFileSync(new URL('./build.mts', import.meta.url), script)
  const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  const css = join(src, 'theme.css')
  const config = join(src, 'theme.json')
  const colors = { canvas: '#fcfcfc', terminalBackground: '#fcfcfc', border: '#00000026' }
  const dark = { canvas: '#1e1e1e', terminalBackground: '#1e1e1e', border: '#ffffff26' }
  const metadata = { version: 1, name: 'T3 macOS Liquid', appearance: 'light', colors, variants: { dark } }
  writeFileSync(config, JSON.stringify(metadata))
  const rule = '  /* comment */ [data-slot="a  b"] { width: calc(100% - 1rem); }\n'
  writeFileSync(css, rule)
  assert.equal(run().status, 0)
  const output = readFileSync(dist, 'utf8')
  assert.deepEqual(JSON.parse(output), { ...metadata, css: '[data-slot="a  b"]{width: calc(100% - 1rem)}' })
  assert.equal(run('--check').status, 0)
  assert.match(run('--unknown').stderr, /Usage/)

  writeFileSync(css, rule + 'button { color: red; }')
  assert.match(run('--check').stderr, /Rebuild/)
  assert.equal(readFileSync(dist, 'utf8'), output)
  writeFileSync(css, ' \n')
  assert.match(run().stderr, /Empty theme stylesheet/)
  writeFileSync(css, rule)
  for (const [patch, expected] of [
    [{ terminalBackground: '#282828' }, /must match/],
    [{ border: undefined }, /Missing border/],
    [{ border: 1 }, /Invalid dark color/],
    [{ border: '#zzzzzz' }, /Invalid dark color/],
  ] as const) {
    writeFileSync(config, JSON.stringify({ ...metadata, variants: { dark: { ...dark, ...patch } } }))
    assert.match(run().stderr, expected)
    assert.equal(readFileSync(dist, 'utf8'), output)
  }
})
