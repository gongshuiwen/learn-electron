export type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution'

const calloutKinds = new Set<string>(['note', 'tip', 'important', 'warning', 'caution'])

export function isCalloutKind(value: unknown): value is CalloutKind {
  return typeof value === 'string' && calloutKinds.has(value)
}

type HastElement = {
  type: 'element'
  tagName: string
  properties?: Record<string, unknown>
  children: HastNode[]
}

type HastText = {
  type: 'text'
  value: string
}

type HastRoot = { type: 'root'; children: HastNode[] }
type HastNode = HastElement | HastText | { type: string; children?: HastNode[]; value?: string }

const calloutMarkerPattern = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\r?\n|$)/iu

function isElement(node: HastNode | undefined): node is HastElement {
  return Boolean(node && node.type === 'element' && 'tagName' in node)
}

function isText(node: HastNode | undefined): node is HastText {
  return Boolean(node && node.type === 'text' && typeof node.value === 'string')
}

function isWhitespaceText(node: HastNode): boolean {
  return isText(node) && node.value.trim() === ''
}

function isDiffEditWrapper(node: HastNode | undefined): node is HastElement {
  if (!isElement(node)) return false
  if (node.tagName !== 'ins' && node.tagName !== 'del') return false
  const className = node.properties?.className
  return Array.isArray(className) && className.includes('diff-edit')
}

function resolveLeadingText(container: HastElement): {
  host: HastElement
  node: HastText
} | null {
  const firstInline = container.children[0]
  if (isText(firstInline)) return { host: container, node: firstInline }
  if (isDiffEditWrapper(firstInline)) {
    const inner = firstInline.children[0]
    if (isText(inner)) return { host: firstInline, node: inner }
  }
  return null
}

function detectCalloutBlockquote(blockquote: HastElement): CalloutKind | null {
  const firstIndex = blockquote.children.findIndex((child) => !isWhitespaceText(child))
  if (firstIndex === -1) return null
  const firstChild = blockquote.children[firstIndex]
  if (!isElement(firstChild) || firstChild.tagName !== 'p') return null

  const leading = resolveLeadingText(firstChild)
  if (!leading) return null

  const match = calloutMarkerPattern.exec(leading.node.value)
  if (!match) return null

  const kind = match[1]!.toLowerCase() as CalloutKind
  const remainder = leading.node.value.slice(match[0].length)
  if (remainder) {
    leading.node.value = remainder
  } else {
    leading.host.children.shift()
    if (leading.host !== firstChild && leading.host.children.length === 0) {
      firstChild.children.shift()
    }
    const nextInline = firstChild.children[0]
    if (isElement(nextInline) && nextInline.tagName === 'br') {
      firstChild.children.shift()
    }
    if (firstChild.children.every(isWhitespaceText)) {
      blockquote.children.splice(firstIndex, 1)
    }
  }

  return kind
}

function transformNode(parent: HastRoot | HastElement): void {
  for (const child of parent.children) {
    if (!isElement(child)) continue
    if (child.tagName === 'blockquote') {
      const kind = detectCalloutBlockquote(child)
      if (kind) {
        child.properties = { ...child.properties, 'data-callout': kind }
      }
    }
    transformNode(child)
  }
}

/** 识别 GitHub 风格 GFM Callout（`> [!NOTE|TIP|IMPORTANT|WARNING|CAUTION]`），剥离首行标记并写入 `data-callout` */
export function rehypeGfmCallout() {
  return (tree: HastRoot) => {
    transformNode(tree)
  }
}
