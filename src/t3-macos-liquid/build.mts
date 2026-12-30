import { readFileSync, writeFileSync } from 'node:fs'

const source = new URL('./theme.json', import.meta.url)
const styles = new URL('./theme.css', import.meta.url)
const output = new URL('../../themes/t3-macos-liquid.json', import.meta.url)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function palette(value: unknown, mode: 'light' | 'dark'): Record<string, string> {
  if (!isRecord(value)) throw new Error(`Missing ${mode} palette`)
  const colors: Record<string, string> = {}
  for (const [role, color] of Object.entries(value)) {
    if (!/^[a-z][a-zA-Z0-9]*$/.test(role) || typeof color !== 'string' ||
        !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(color)) {
      throw new Error(`Invalid ${mode} color for ${role}`)
    }
    colors[role] = color
  }
  if (!colors.canvas || colors.terminalBackground !== colors.canvas) {
    throw new Error(`The ${mode} terminal background must match the canvas`)
  }
  return colors
}

function build(config: unknown, css: string): string {
  if (!isRecord(config) || config.version !== 1 || config.name !== 'T3 macOS Liquid' ||
      config.appearance !== 'light' || !isRecord(config.variants) || 'css' in config) {
    throw new Error('Expected T3 macOS Liquid v1 metadata with a dark variant and separate CSS')
  }
  const light = palette(config.colors, 'light')
  const dark = palette(config.variants.dark, 'dark')
  for (const role of new Set([...Object.keys(light), ...Object.keys(dark)])) {
    if (!Object.hasOwn(light, role) || !Object.hasOwn(dark, role)) {
      throw new Error(`Missing ${role} in one palette`)
    }
  }
  // Strip comments and redundant punctuation whitespace while preserving
  // quoted strings, calc() spaces, media queries and escaped lines intact.
  const compact = /\\\r?\n/.test(css) ? css : compactCssLossless(css)
  if (!compact.trim()) throw new Error('Empty theme stylesheet')
  return JSON.stringify({ ...config, css: compact }, null, 2) + '\n'
}

function compactCssLossless(src: string): string {
  const tokens = src.match(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^"'/]+|\/(?!\*)/g) ?? [src]
  let out = ''
  for (const tok of tokens) {
    if (tok.startsWith('/*')) continue
    if (tok.startsWith('"') || tok.startsWith("'")) {
      out += tok
      continue
    }
    out += tok
      .replace(/^[ \t]+/gm, '')
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{2,}/g, '\n')
      .replace(/[ \t]*([{};,])[ \t]*/g, '$1')
      .replace(/[ \t]+!important/g, '!important')
      .replace(/;\n?\}/g, '}')
  }
  return out.replace(/\n{2,}/g, '\n').trim()
}

const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && args[0] !== '--check')) {
  throw new Error('Usage: node src/t3-macos-liquid/build.mts [--check]')
}
const metadata: unknown = JSON.parse(readFileSync(source, 'utf8'))
const file = build(metadata, readFileSync(styles, 'utf8'))
if (args[0] === '--check') {
  if (file !== readFileSync(output, 'utf8')) throw new Error('Rebuild themes/t3-macos-liquid.json')
} else {
  writeFileSync(output, file)
}
