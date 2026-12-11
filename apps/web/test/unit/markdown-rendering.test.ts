import fc from 'fast-check'
import { expect, test } from 'vitest'
import {
  normalizeMathDelimiters,
  prepareMarkdownContent,
  splitMarkdownBlocks,
} from '@/features/chat/markdown-blocks'
import {
  codeFilename,
  formatTableAsCsv,
  formatTableAsMarkdown,
  formatTableAsTsv,
  sanitizeMermaidSvg,
} from '@/features/chat/markdown-export'
import { rehypeGfmCallout } from '@/features/chat/rehype-gfm-callout'
import { neutralizeInlineStyleAttributes } from '@/features/chat/rehype-katex-csp'

test('normalizes LaTeX delimiters while protecting currency, shell variables and code', () => {
  expect(normalizeMathDelimiters('行内公式 \\(E = mc^2\\) 与 $a + b$')).toBe(
    '行内公式 $E = mc^2$ 与 $a + b$',
  )
  expect(normalizeMathDelimiters('块公式：\\[\\sum_{i=1}^n i\\]')).toContain(
    '$$\n\\sum_{i=1}^n i\n$$',
  )

  // 货币金额和 Shell 变量不被误配对为行内数学公式
  expect(normalizeMathDelimiters('价格是 $100 到 $200 之间')).toBe('价格是 \\$100 到 \\$200 之间')
  expect(normalizeMathDelimiters('成本从$10涨到$20')).toBe('成本从\\$10涨到\\$20')
  expect(normalizeMathDelimiters('检查 $HOME 和 $PATH 配置')).toBe('检查 \\$HOME 和 \\$PATH 配置')

  // 围栏代码和行内代码中的定界符原样保留
  const withCode = [
    '行内代码 `$x$` 和 `\\(y\\)`',
    '```bash',
    'echo $HOME $PATH \\(keep\\)',
    '```',
  ].join('\n')
  expect(normalizeMathDelimiters(withCode)).toBe(withCode)
})

test('prepares streaming markdown by healing unclosed syntax without leaking link placeholders', () => {
  expect(prepareMarkdownContent('正在生成 **重点内容', true)).toBe('正在生成 **重点内容**')
  expect(prepareMarkdownContent('查看 [文档](https://example.com/incomp', true)).toBe('查看 文档')
  expect(prepareMarkdownContent('区间 20~25 分钟', true)).toBe('区间 20\\~25 分钟')
})

test('splits top-level markdown blocks while keeping fences, math blocks, loose lists and refs intact', () => {
  const sample = [
    '# 标题',
    '',
    '第一段文字。',
    '',
    '```ts',
    'const a = 1',
    '',
    'const b = 2',
    '```',
    '',
    '$$',
    'x = 1',
    '',
    'y = 2',
    '$$',
    '',
    '1. 第一项',
    '',
    '2. 第二项',
  ].join('\n')

  const blocks = splitMarkdownBlocks(sample)
  expect(blocks).toEqual([
    '# 标题',
    '第一段文字。',
    '```ts\nconst a = 1\n\nconst b = 2\n```',
    '$$\nx = 1\n\ny = 2\n$$',
    '1. 第一项\n\n2. 第二项',
  ])

  const withRefs = '参考 [Ashore][1]。\n\n[1]: https://example.com'
  expect(splitMarkdownBlocks(withRefs)).toEqual([withRefs])

  const listWithIndentedFence = [
    '1. 第一步',
    '',
    '   ```ts',
    '   const a = 1',
    '',
    '   const b = 2',
    '   ```',
    '',
    '2. 第二步',
  ].join('\n')
  expect(splitMarkdownBlocks(listWithIndentedFence)).toEqual([listWithIndentedFence])
})

test('normalizeMathDelimiters preserves fenced code blocks for arbitrary text', () => {
  fc.assert(
    fc.property(
      fc.string({ maxLength: 80 }).filter((value) => !value.includes('```')),
      (code) => {
        const fenced = `\`\`\`ts\n${code}\n\`\`\``
        expect(normalizeMathDelimiters(fenced)).toBe(fenced)
      },
    ),
    { numRuns: 80 },
  )
})

test('formats tables and sanitizes mermaid SVG without external font imports', () => {
  const table = {
    headers: ['列 A', '含|管道', '含,逗号'],
    rows: [
      ['值 1', 'a|b', 'x, "y"'],
      ['值 2', '普通', 'clean'],
    ],
  }

  expect(formatTableAsMarkdown(table)).toBe(
    [
      '| 列 A | 含\\|管道 | 含,逗号 |',
      '| --- | --- | --- |',
      '| 值 1 | a\\|b | x, "y" |',
      '| 值 2 | 普通 | clean |',
    ].join('\n'),
  )
  expect(formatTableAsCsv(table, true)).toBe(
    '\uFEFF列 A,含|管道,"含,逗号"\r\n值 1,a|b,"x, ""y"""\r\n值 2,普通,clean',
  )
  expect(formatTableAsTsv(table)).toBe(
    '列 A\t含|管道\t含,逗号\n值 1\ta|b\tx, "y"\n值 2\t普通\tclean',
  )

  expect(codeFilename('tsx')).toBe('snippet.tsx')
  expect(codeFilename('mermaid')).toBe('diagram.mmd')
  expect(codeFilename('unknown')).toBe('snippet.txt')

  const rawSvg = [
    '<svg viewBox="0 0 100 50">',
    '<style>',
    "@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400&amp;display=swap');",
    "text { font-family: 'Inter', system-ui, sans-serif; }",
    '</style>',
    '</svg>',
  ].join('\n')
  const sanitized = sanitizeMermaidSvg(rawSvg)
  expect(sanitized).not.toContain('fonts.googleapis.com')
  expect(sanitized).not.toContain('@import')
  expect(sanitized).toContain('xmlns="http://www.w3.org/2000/svg"')
  expect(sanitized).toContain('Inter')
  expect(sanitized).toContain('PingFang SC')
  expect(sanitized).toContain('Microsoft YaHei')
  expect(sanitized).toContain('Noto Sans CJK SC')

  const katexHtml =
    '<span class="strut" style="height:0.6944em;">literal style="keep"</span><span data-style="ok" style="top:-2em;"></span>'
  expect(neutralizeInlineStyleAttributes(katexHtml)).toBe(
    '<span class="strut" data-katex-style="height:0.6944em;">literal style="keep"</span><span data-style="ok" data-katex-style="top:-2em;"></span>',
  )
})

test('rehypeGfmCallout tags alert blockquotes and strips markers without touching normal quotes', () => {
  const transform = rehypeGfmCallout()
  const makeQuote = (
    children: Array<{
      type: 'element'
      tagName: string
      children: Array<
        | { type: 'text'; value: string }
        | { type: 'element'; tagName: string; children: Array<{ type: 'text'; value: string }> }
      >
    }>,
  ) => ({
    type: 'element' as const,
    tagName: 'blockquote',
    properties: {} as Record<string, unknown>,
    children,
  })

  const tipQuote = makeQuote([
    {
      type: 'element',
      tagName: 'p',
      children: [{ type: 'text', value: '[!TIP]\n使用纯 CSS 滚动渐隐。' }],
    },
  ])
  const warnQuote = makeQuote([
    {
      type: 'element',
      tagName: 'p',
      children: [
        { type: 'text', value: '[!WARNING]\n' },
        { type: 'element', tagName: 'strong', children: [{ type: 'text', value: '注意' }] },
        { type: 'text', value: '：保留列对齐。' },
      ],
    },
  ])
  const noteQuote = makeQuote([
    { type: 'element', tagName: 'p', children: [{ type: 'text', value: '[!NOTE]' }] },
    { type: 'element', tagName: 'p', children: [{ type: 'text', value: '独立段落内容。' }] },
  ])
  const plainQuote = makeQuote([
    { type: 'element', tagName: 'p', children: [{ type: 'text', value: '普通引用文本' }] },
  ])

  transform({
    type: 'root',
    children: [tipQuote, warnQuote, noteQuote, plainQuote],
  })

  expect(tipQuote.properties['data-callout']).toBe('tip')
  expect(tipQuote.children[0]?.children[0]).toEqual({
    type: 'text',
    value: '使用纯 CSS 滚动渐隐。',
  })

  expect(warnQuote.properties['data-callout']).toBe('warning')
  expect(warnQuote.children[0]?.children.length).toBe(2)
  expect(warnQuote.children[0]?.children[0]).toMatchObject({ type: 'element', tagName: 'strong' })

  expect(noteQuote.properties['data-callout']).toBe('note')
  expect(noteQuote.children.length).toBe(1)
  expect(noteQuote.children[0]?.children[0]).toEqual({ type: 'text', value: '独立段落内容。' })

  expect(plainQuote.properties['data-callout']).toBeUndefined()
  expect(plainQuote.children[0]?.children[0]).toEqual({ type: 'text', value: '普通引用文本' })
})
