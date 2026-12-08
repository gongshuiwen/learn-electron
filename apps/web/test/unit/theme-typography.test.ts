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

  const leakedFiles: string[] = []
  for (const file of walkCssFiles(webSrcDir)) {
    const rel = relative(webSrcDir, file).replace(/\\/gu, '/')
    if (rel === 'styles/theme.css' || rel === 'features/chat/styles/sidebar.css') continue
    if (/--badge-[a-z-]+/u.test(readFileSync(file, 'utf8'))) leakedFiles.push(rel)
  }
  expect(leakedFiles).toEqual([])
})
