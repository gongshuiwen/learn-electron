import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const webSrcDir = fileURLToPath(new URL('../../src', import.meta.url))

function parseUnicodeRanges(rangeText: string): Array<[number, number]> {
  return Array.from(rangeText.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/giu), (match) => [
    Number.parseInt(match[1]!, 16),
    Number.parseInt(match[2] ?? match[1]!, 16),
  ])
}

function inRanges(ranges: Array<[number, number]>, char: string): boolean {
  const cp = char.codePointAt(0)!
  return ranges.some(([start, end]) => cp >= start && cp <= end)
}

test('Inter unicode-range covers Latin while leaving CJK punctuation and quotes to Chinese fonts', () => {
  const globalCss = readFileSync(join(webSrcDir, 'styles/global.css'), 'utf8')
  const interFaces = Array.from(
    globalCss.matchAll(/@font-face\s*\{[^}]*font-family:\s*Inter;[^}]*\}/gu),
  ).map((match) => match[0])
  expect(interFaces.length).toBe(2)

  for (const face of interFaces) {
    const rangeText = /unicode-range:\s*([^;]+);/u.exec(face)?.[1]
    expect(rangeText).toBeTruthy()
    const ranges = parseUnicodeRanges(rangeText!)
    for (const latin of ['A', 'z', '0', '9', '-', '/', ':']) {
      expect(inRanges(ranges, latin), latin).toBe(true)
    }
    for (const cjkOrQuote of ['“', '”', '‘', '’', '—', '…', '中', '龘']) {
      expect(inRanges(ranges, cjkOrQuote), cjkOrQuote).toBe(false)
    }
  }
})

test('global.css enforces Inter, native CJK, JetBrains Mono stacks, fallback metrics and 3-tier scale', () => {
  const globalCss = readFileSync(join(webSrcDir, 'styles/global.css'), 'utf8')
  const themeBlock = /@theme\s+inline\s*\{([\s\S]*?)\n\}/u.exec(globalCss)?.[1] ?? ''
  const fontSans = /--font-sans:\s*([^;]+);/u.exec(themeBlock)?.[1] ?? ''
  const fontMono = /--font-mono:\s*([^;]+);/u.exec(themeBlock)?.[1] ?? ''

  expect(fontSans).not.toContain('Noto Sans SC Variable')
  for (const family of [
    'Inter',
    "'Inter Fallback'",
    "'PingFang SC'",
    "'Microsoft YaHei'",
    "'Noto Sans CJK SC'",
  ]) {
    expect(fontSans).toContain(family)
  }
  expect(fontSans.indexOf("'Microsoft YaHei'")).toBeLessThan(fontSans.indexOf("'Segoe UI'"))

  expect(fontMono).not.toContain('Maple Mono')
  expect(fontMono).not.toContain('Noto Sans SC Variable')
  for (const family of [
    "'JetBrains Mono'",
    "'SF Mono'",
    'Consolas',
    "'PingFang SC'",
    "'Microsoft YaHei'",
    "'Noto Sans CJK SC'",
  ]) {
    expect(fontMono).toContain(family)
  }
  expect(themeBlock).not.toContain('--font-code:')

  const interFallbackFace = /@font-face\s*\{[^}]*font-family:\s*'Inter Fallback';[^}]*\}/u.exec(
    globalCss,
  )?.[0]
  expect(interFallbackFace).toContain('ascent-override:')
  expect(interFallbackFace).toContain('descent-override:')
  expect(interFallbackFace).toContain('line-gap-override:')
  expect(interFallbackFace).toContain('size-adjust:')

  expect(globalCss).toContain("url('../assets/fonts/inter-latin-wght-italic.woff2')")
  expect(globalCss).toContain("url('../assets/fonts/jetbrains-mono-latin-wght-normal.woff2')")

  expect(themeBlock).toContain('--text-base: 0.9375rem;')
  expect(themeBlock).toContain('--font-weight-normal: 400;')
  expect(themeBlock).toContain('--font-weight-medium: 500;')
  expect(themeBlock).toContain('--font-weight-semibold: 600;')
  expect(globalCss).not.toContain('--weight-ui')
  expect(globalCss).not.toContain('--weight-prose-strong')
  expect(globalCss).not.toContain('--type-body')
  expect(globalCss).not.toContain('--type-title')
})

test('markdown.css isolates code blocks and inline code from text-autospace and cv features', () => {
  const markdownCss = readFileSync(join(webSrcDir, 'features/chat/styles/markdown.css'), 'utf8')
  expect(markdownCss).not.toContain("'cv02'")
  expect(markdownCss).not.toContain('--weight-')

  const codeBlockPre = /\.code-block\s+pre\s*\{[^}]*\}/u.exec(markdownCss)?.[0] ?? ''
  expect(codeBlockPre).toContain('font-family: var(--font-mono);')
  expect(codeBlockPre).toContain('text-autospace: no-autospace;')
  expect(codeBlockPre).toContain('font-feature-settings: normal;')

  const inlineCode = /:not\(pre\)\s*>\s*code\s*\{[^}]*\}/u.exec(markdownCss)?.[0] ?? ''
  expect(inlineCode).toContain('font-family: var(--font-mono);')
  expect(inlineCode).toContain('font-size: 0.875em;')
  expect(inlineCode).toContain('margin-inline:')
  expect(inlineCode).not.toContain('border:')
  expect(inlineCode).toContain('text-autospace: no-autospace;')
  expect(inlineCode).toContain('font-feature-settings: normal;')
  expect(markdownCss).toMatch(/@media\s*\(forced-colors:\s*active\)[\s\S]*:not\(pre\)\s*>\s*code/u)
})
