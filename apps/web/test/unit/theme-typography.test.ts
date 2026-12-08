import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const webSrcDir = fileURLToPath(new URL('../../src', import.meta.url))

function walkCssFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walkCssFiles(full, out)
    else if (entry.name.endsWith('.css')) out.push(full)
  }
  return out
}

function parseTokenNames(block: string): string[] {
  const cleaned = block.replace(/\/\*[\s\S]*?\*\//gu, '')
  return Array.from(cleaned.matchAll(/(--[a-z0-9-]+)\s*:/giu), (match) => match[1]!).sort()
}

test('theme.css keeps exact light/dark token parity and isolates --badge-* tokens', () => {
  const themeCss = readFileSync(join(webSrcDir, 'styles/theme.css'), 'utf8')
  const lightBlock = /:root\s*\{([\s\S]*?)\n\}/u.exec(themeCss)?.[1]
  const darkBlock = /:root\.dark\s*\{([\s\S]*?)\n\}/u.exec(themeCss)?.[1]
  expect(lightBlock).toBeTruthy()
  expect(darkBlock).toBeTruthy()
  expect(parseTokenNames(darkBlock!)).toEqual(parseTokenNames(lightBlock!))
  expect(themeCss).not.toMatch(/var\(--badge-/u)

  const leakedBadges: string[] = []
  const leakedDark: string[] = []
  for (const file of walkCssFiles(webSrcDir)) {
    const rel = relative(webSrcDir, file).replace(/\\/gu, '/')
    const css = readFileSync(file, 'utf8')
    if (rel !== 'styles/theme.css' && rel !== 'features/chat/styles/sidebar.css') {
      if (/--badge-[a-z-]+/u.test(css)) leakedBadges.push(rel)
    }
    if (rel !== 'styles/theme.css' && rel !== 'styles/global.css') {
      if (/:root\.dark\b/u.test(css)) leakedDark.push(rel)
    }
  }
  expect(leakedBadges).toEqual([])
  expect(leakedDark).toEqual([])
})

test('Source Han Sans CN fallback restricts unicode-range to CJK blocks', () => {
  const globalCss = readFileSync(join(webSrcDir, 'styles/global.css'), 'utf8')
  const fallbackFace = /@font-face\s*\{[^}]*font-family:\s*'Source Han Sans CN';[^}]*\}/u.exec(
    globalCss,
  )?.[0]
  const rangeText = /unicode-range:\s*([^;]+);/u.exec(fallbackFace ?? '')?.[1]
  expect(rangeText).toBeTruthy()

  const ranges = Array.from(rangeText!.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/giu), (match) => [
    Number.parseInt(match[1]!, 16),
    Number.parseInt(match[2] ?? match[1]!, 16),
  ])
  const contains = (char: string) => {
    const cp = char.codePointAt(0)!
    return ranges.some(([start, end]) => cp >= start! && cp <= end!)
  }

  for (const rareCjk of ['龘', '㐀', '𠀀']) expect(contains(rareCjk), rareCjk).toBe(true)
  for (const nonCjk of ['⌘', '⌃', '✅', '🚀', '👍', 'ā', 'č', '─']) {
    expect(contains(nonCjk), nonCjk).toBe(false)
  }
})

test('global.css enforces cross-platform font fallbacks, Inter metrics, default line-heights and semantic weights', () => {
  const globalCss = readFileSync(join(webSrcDir, 'styles/global.css'), 'utf8')
  const themeBlock = /@theme\s+inline\s*\{([\s\S]*?)\n\}/u.exec(globalCss)?.[1] ?? ''
  const fontSans = /--font-sans:\s*([^;]+);/u.exec(themeBlock)?.[1] ?? ''
  const fontMono = /--font-mono:\s*([^;]+);/u.exec(themeBlock)?.[1] ?? ''

  for (const family of [
    "'Inter Fallback'",
    "'PingFang SC'",
    "'Microsoft YaHei'",
    "'Noto Sans CJK SC'",
  ]) {
    expect(fontSans).toContain(family)
  }
  for (const family of [
    "'SF Mono'",
    'Consolas',
    "'PingFang SC'",
    "'Microsoft YaHei'",
    "'Noto Sans CJK SC'",
  ]) {
    expect(fontMono).toContain(family)
  }

  const interFallbackFace = /@font-face\s*\{[^}]*font-family:\s*'Inter Fallback';[^}]*\}/u.exec(
    globalCss,
  )?.[0]
  expect(interFallbackFace).toContain('ascent-override:')
  expect(interFallbackFace).toContain('descent-override:')
  expect(interFallbackFace).toContain('line-gap-override:')
  expect(interFallbackFace).toContain('size-adjust:')

  expect(themeBlock).toMatch(/--text-body--line-height:\s*[^;]+;/u)
  expect(themeBlock).toMatch(/--text-title--line-height:\s*[^;]+;/u)
  expect(themeBlock).toContain('--font-weight-normal: var(--weight-regular);')
  expect(themeBlock).toContain('--font-weight-medium: var(--weight-medium);')
  expect(themeBlock).toContain('--font-weight-semibold: var(--weight-semibold);')

  // 禁止在业务样式中直接写散落数值字重（@font-face 声明除外），确保字重受语义变量约束
  const rawWeights: string[] = []
  for (const file of walkCssFiles(webSrcDir)) {
    const rel = relative(webSrcDir, file).replace(/\\/gu, '/')
    const stripped = readFileSync(file, 'utf8').replace(/@font-face\s*\{[\s\S]*?\}/gu, '')
    const matches = stripped.match(/font-weight:\s*\d+/gu)
    if (matches) rawWeights.push(`${rel}: ${matches.join(', ')}`)
  }
  expect(rawWeights).toEqual([])
})
