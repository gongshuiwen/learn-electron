export type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution'

type HastElement = {
  type: 'element'
  tagName: string
  properties?: Record<string, unknown>
  children: HastNode[]
}

type HastRoot = { type: 'root'; children: HastNode[] }
type HastNode =
  | HastElement
  | { type: 'text'; value: string }
  | { type: string; children?: HastNode[]; value?: string }

const calloutMarkerPattern = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\r?\n|$)/iu

function isElement(node: HastNode | undefined): node is HastElement {
  return Boolean(node && node.type === 'element' && 'tagName' in node)
}

function isWhitespaceText(node: HastNode): boolean {
  return node.type === 'text' && typeof node.value === 'string' && node.value.trim() === ''
}

function detectCalloutBlockquote(blockquote: HastElement): CalloutKind | null {
  const firstIndex = blockquote.children.findIndex((child) => !isWhitespaceText(child))
  if (firstIndex === -1) return null
  const firstChild = blockquote.children[firstIndex]
  if (!isElement(firstChild) || firstChild.tagName !== 'p') return null

  const firstInline = firstChild.children[0]
  if (!firstInline || firstInline.type !== 'text' || typeof firstInline.value !== 'string') {
    return null
  }

  const match = calloutMarkerPattern.exec(firstInline.value)
  if (!match) return null

  const kind = match[1]!.toLowerCase() as CalloutKind
  const remainder = firstInline.value.slice(match[0].length)
  if (remainder) {
    firstInline.value = remainder
  } else {
    firstChild.children.shift()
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
