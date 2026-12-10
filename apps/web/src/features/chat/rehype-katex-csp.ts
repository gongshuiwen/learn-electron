import katex from 'katex'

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

function readClassNames(node: HastElement): string[] {
  const value = node.properties?.className
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string')
  return typeof value === 'string' ? value.split(/\s+/u).filter(Boolean) : []
}

function extractText(node: HastNode): string {
  if (node.type === 'text' && typeof node.value === 'string') return node.value
  return 'children' in node && Array.isArray(node.children)
    ? node.children.map(extractText).join('')
    : ''
}

/**
 * 将 KaTeX HTML 标签内的 `style=` 属性改名为无害的 `data-katex-style=`，
 * 避免浏览器 `<template>` 解析阶段触发 `style-src 'self'` CSP 违规日志。
 */
export function neutralizeInlineStyleAttributes(html: string): string {
  return html.replace(/<[a-zA-Z][^>]*>/gu, (tag) =>
    tag.replace(/(\s)style=(?=["'])/giu, '$1data-katex-style='),
  )
}

function domNodeToHast(node: ChildNode): HastNode | null {
  if (node.nodeType === Node.TEXT_NODE) return { type: 'text', value: node.nodeValue ?? '' }
  if (node.nodeType !== Node.ELEMENT_NODE) return null

  const element = node as Element
  const properties: Record<string, unknown> = {}
  for (const attr of Array.from(element.attributes)) {
    if (attr.name === 'data-katex-style') properties.style = attr.value
    else if (attr.name === 'class') properties.className = attr.value.split(/\s+/u).filter(Boolean)
    else properties[attr.name] = attr.value
  }

  const children: HastNode[] = []
  for (const child of Array.from(element.childNodes)) {
    const converted = domNodeToHast(child)
    if (converted) children.push(converted)
  }
  return { type: 'element', tagName: element.localName, properties, children }
}

function renderKatexToHast(expression: string, displayMode: boolean): HastNode[] {
  if (typeof document === 'undefined') return [{ type: 'text', value: expression }]
  const html = katex.renderToString(expression, {
    displayMode,
    strict: 'ignore',
    throwOnError: false,
    errorColor: 'var(--destructive-text)',
  })
  const template = document.createElement('template')
  template.innerHTML = neutralizeInlineStyleAttributes(html)
  const nodes: HastNode[] = []
  for (const child of Array.from(template.content.childNodes)) {
    const converted = domNodeToHast(child)
    if (converted) nodes.push(converted)
  }
  return nodes
}

function transformParent(parent: HastRoot | HastElement): void {
  const nextChildren: HastNode[] = []

  for (const child of parent.children) {
    if (child.type === 'element' && 'tagName' in child) {
      if (child.tagName === 'pre') {
        const mathCode = child.children.find(
          (nested): nested is HastElement =>
            nested.type === 'element' &&
            'tagName' in nested &&
            nested.tagName === 'code' &&
            readClassNames(nested).some(
              (name) => name === 'language-math' || name === 'math-display',
            ),
        )
        if (mathCode) {
          const source = extractText(mathCode)
          const rendered = renderKatexToHast(source, true)
          const trimmed = source.trim()
          if (trimmed) {
            nextChildren.push({
              type: 'element',
              tagName: 'div',
              properties: { 'data-math-source': trimmed },
              children: rendered,
            })
          } else {
            nextChildren.push(...rendered)
          }
          continue
        }
      }

      if (child.tagName === 'code') {
        const classes = readClassNames(child)
        if (classes.includes('math-display') || classes.includes('math-inline')) {
          nextChildren.push(
            ...renderKatexToHast(extractText(child), classes.includes('math-display')),
          )
          continue
        }
      }

      transformParent(child)
    }
    nextChildren.push(child)
  }

  parent.children = nextChildren
}

/** 严格生产 CSP 兼容的 KaTeX rehype 插件，交由 `react-markdown` 通过 CSSOM 安全应用样式 */
export function rehypeKatexCsp() {
  return (tree: HastRoot) => {
    transformParent(tree)
  }
}
