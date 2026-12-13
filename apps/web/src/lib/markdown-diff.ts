import type { DiffHunk } from './diff'
import { alignTextLines, textChanges } from './diff-text'

export type DocumentMode = 'compare' | 'before' | 'after'

export interface MarkdownPreview {
  before: string
  after: string
  canCompare: boolean
}

// 不把半张表、失去开头的围栏或缺少定义的引用解释为一篇完整文档。
function brokenFragment(source: string) {
  const lines = source.split('\n')
  let fence = ''
  for (const [i, line] of lines.entries()) {
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (opening?.startsWith(fence) && line.trim() === opening) fence = ''
      continue
    }
    if (opening) {
      fence = opening
      continue
    }
    if (
      /^\s*\|.*\||\s\|\s/.test(line) &&
      !lines[i - 1]?.includes('|') &&
      !/^\s*\|?\s*:?-+:?\s*\|/.test(lines[i + 1] ?? '')
    )
      return true
    if (/\]\[[^\]]*\]|\]\([^)]*$/.test(line)) return true
  }
  return Boolean(fence)
}

export function prepareMarkdown(hunk: DiffHunk): MarkdownPreview | null {
  if (!hunk.complete) return null
  const oldLines: string[] = []
  const newLines: string[] = []
  let changedText = false
  let changedStructure = false
  for (const { marker, text } of hunk.rows) {
    if (marker !== '+') oldLines.push(text)
    if (marker !== '−') newLines.push(text)
    if (marker === ' ') continue
    changedText ||= Boolean(text.trim())
    // 排版可能隐藏目标或结构变化。这类片段只允许单独阅读前后版本。
    changedStructure ||=
      /(?:!\[|\]\(|<[/!]?[A-Za-z]|^\s*(?:```|~~~|[-*]{3,}\s*$|\[[^\]]+\]:))/.test(text) ||
      (hunk.stats.added > 0 && hunk.stats.removed > 0 && /^\s*\|?\s*:?-+\s*\|/.test(text))
  }
  const before = oldLines.join('\n')
  const after = newLines.join('\n')
  if (brokenFragment(before) || brokenFragment(after)) return null
  return { before, after, canCompare: changedText && !changedStructure }
}

interface MdNode {
  type: string
  value?: string
  depth?: number
  checked?: boolean
  ordered?: boolean
  start?: number
  children?: MdNode[]
  data?: { hName: string; hProperties: { className: string[] } }
}

function plain(node: MdNode): string {
  return node.value ?? node.children?.map(plain).join(' ') ?? ''
}

function mark(node: MdNode, tag: 'ins' | 'del'): MdNode {
  // 保留 listItem、tableRow 等结构，在其文字叶子上添加语义标记。
  if (node.children) return { ...node, children: node.children.map((child) => mark(child, tag)) }
  return {
    type: 'diff',
    data: { hName: tag, hProperties: { className: ['diff-edit'] } },
    children: [node],
  }
}

function mergeNode(left: MdNode, right: MdNode): MdNode[] {
  if (
    left.type !== right.type ||
    left.depth !== right.depth ||
    left.checked !== right.checked ||
    left.ordered !== right.ordered ||
    left.start !== right.start
  )
    return [mark(left, 'del'), mark(right, 'ins')]
  if (right.type === 'text') {
    return textChanges(left.value ?? '', right.value ?? '').map((part) => {
      const node = { type: 'text', value: part.text }
      return part.kind === 'same' ? node : mark(node, part.kind === 'add' ? 'ins' : 'del')
    })
  }
  if (!right.children || !left.children) {
    return left.value === right.value ? [right] : [mark(left, 'del'), mark(right, 'ins')]
  }
  if (
    right.type === 'tableCell' &&
    plain(left) !== plain(right) &&
    plain(left).length + plain(right).length < 48
  ) {
    return [
      {
        ...right,
        children: [
          ...left.children.map((c) => mark(c, 'del')),
          { type: 'text', value: ' → ' },
          ...right.children.map((c) => mark(c, 'ins')),
        ],
      },
    ]
  }
  const asLine = (node: MdNode) => ({ node, text: node.type + ' ' + plain(node) })
  const pairs =
    left.children.length === right.children.length
      ? left.children.map((node, i) => ({ left: { node }, right: { node: right.children![i]! } }))
      : alignTextLines(left.children.map(asLine), right.children.map(asLine))
  return [
    {
      ...right,
      children: pairs.flatMap(({ left: a, right: b }) => {
        if (!a) return [mark(b!.node, 'ins')]
        if (!b) return [mark(a.node, 'del')]
        return mergeNode(a.node, b.node)
      }),
    },
  ]
}

/** 使用同一 remark 解析器生成新旧语法树，标记来自本地节点，文件内容始终按文本处理。 */
export function remarkDiff(this: { parse: (source: string) => unknown }, before: string) {
  return (tree: MdNode) => {
    const old = this.parse(before) as MdNode
    return mergeNode(old, tree)[0]
  }
}
