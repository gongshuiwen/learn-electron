import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { CodeViewer } from '@/components/composite/code/code-viewer'
import { DiffSource } from '@/components/composite/diff/DiffSource'
import MarkdownContent from '@/components/composite/markdown/MarkdownContent'
import MarkdownDiff from '@/components/composite/markdown/MarkdownDiff'
import type { DiffHunk } from '@/lib'

const code =
  '// 中英文注释\nexport const ready = true\nexport const retries = 3\nexport const delay = 100'
const markdown = `\`\`\`ts\n${code}\n\`\`\``
const hunk: DiffHunk = {
  header: '@@ -1 +1 @@',
  oldStart: 1,
  oldCount: 1,
  newStart: 1,
  newCount: 1,
  rows: [
    { oldNumber: 1, marker: '−', text: 'export const retries = 2' },
    { number: 1, marker: '+', text: 'export const retries = 3' },
  ],
  stats: { added: 1, removed: 1 },
  complete: true,
  noNewline: false,
}

function fontSize(element: Element): number {
  return Number.parseFloat(getComputedStyle(element).fontSize)
}

function lineHeight(element: Element): number {
  return Number.parseFloat(getComputedStyle(element).lineHeight)
}

test('chat, source and diff code share one rem-based size without resizing UI text', async () => {
  const { container } = await render(
    <div style={{ width: 640, containerType: 'inline-size', containerName: 'reader' }}>
      <div className="text-base">
        <MarkdownContent content={markdown} />
      </div>
      <CodeViewer content={code} language="ts" />
      <DiffSource block={hunk} defer={false} path="example.ts" split={false} wrap />
      <MarkdownDiff preview={{ before: '', after: markdown, canCompare: false }} mode="after" />
      <p className="text-sm" data-testid="ui-text">
        界面文字
      </p>
    </div>,
  )
  const rem = fontSize(document.documentElement)
  const codeSpecs = [
    { selector: '.code-block pre > code', lineHeightRatio: 1.52 },
    { selector: '.code-viewer-text', lineHeightRatio: 1.65 },
    { selector: '.diff-text', lineHeightRatio: 1.65 },
    { selector: '.md-diff-code > code', lineHeightRatio: 1.52 },
  ]
  const codeElements = codeSpecs.map(({ selector, lineHeightRatio }) => {
    const element = container.querySelector(selector)
    expect(element, selector).not.toBeNull()
    return { element: element!, lineHeightRatio }
  })
  const uiElements = [
    '.code-header',
    '.code-viewer-line > span',
    '.project-diff-number',
    '[data-testid="ui-text"]',
  ].map((selector) => {
    const element = container.querySelector(selector)
    expect(element, selector).not.toBeNull()
    return element!
  })
  const lineNumberElements = [uiElements[1]!, uiElements[2]!]
  const uiSizes = uiElements.map(fontSize)

  for (const { element, lineHeightRatio } of codeElements) {
    expect(fontSize(element)).toBeCloseTo(rem * 0.8125)
    expect(lineHeight(element)).toBeCloseTo(rem * 0.8125 * lineHeightRatio)
  }
  expect(uiSizes).toEqual([rem * 0.75, rem * 0.75, rem * 0.75, rem * 0.875])
  for (const number of lineNumberElements) {
    // 1lh 经浏览器 1/64px 布局单位量化（如 21.45px -> 21.4375px），容差 0.05px 仍可严格区分 16px/19.8px 错位。
    expect(lineHeight(number)).toBeCloseTo(rem * 0.8125 * 1.65, 1)
  }

  // 改一个变量即可同步全部代码阅读器的字号与比例行高，且不影响顶栏、行号和常规界面字号。
  container.style.setProperty('--text-code', '1rem')
  for (const { element, lineHeightRatio } of codeElements) {
    expect(fontSize(element)).toBeCloseTo(rem)
    expect(lineHeight(element)).toBeCloseTo(rem * lineHeightRatio)
  }
  expect(uiElements.map(fontSize)).toEqual(uiSizes)
  for (const number of lineNumberElements) {
    expect(lineHeight(number)).toBeCloseTo(rem * 1.65, 1)
  }
})

test('split and narrow diff views retain their compact code size', async () => {
  const { container } = await render(
    <div>
      {[
        { width: 640, split: true, wrap: false },
        { width: 640, split: true, wrap: true },
        { width: 320, split: false, wrap: true },
      ].map(({ width, split, wrap }) => (
        <div
          key={`${width}-${split}-${wrap}`}
          style={{ width, containerType: 'inline-size', containerName: 'reader' }}
        >
          <DiffSource block={hunk} defer={false} path="example.ts" split={split} wrap={wrap} />
        </div>
      ))}
    </div>,
  )
  const rem = fontSize(document.documentElement)
  const views = container.querySelectorAll('.diff-source')
  expect(views.length).toBe(3)
  container.style.setProperty('--text-code', '1rem')
  for (const view of views) {
    const lines = view.querySelectorAll('.diff-text')
    expect(lines.length).toBe(2)
    for (const line of lines) expect(fontSize(line)).toBeCloseTo(rem * 0.75)
  }
})
