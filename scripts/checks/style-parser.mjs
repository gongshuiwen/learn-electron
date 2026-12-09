import { parseSync, Visitor } from 'oxc-parser'

const CSS_TOKEN_LITERAL_RE = /--[a-z0-9-]+/g

export const compact = (text) => text.replace(/\s+/g, ' ').trim()
export const stripImportant = (value) => value.replace(/!important\s*$/i, '').trim()

export function addToMapSet(map, key, value) {
  let set = map.get(key)
  if (!set) {
    set = new Set()
    map.set(key, set)
  }
  set.add(value)
}

export function lineNumberAt(text, offset) {
  let line = 1
  for (let i = 0, limit = Math.min(offset, text.length); i < limit; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1
  }
  return line
}

/** Walk CSS text outside string literals while tracking paren/bracket depth. */
export function scanCss(text, onChar, start = 0) {
  let quote = null
  let escaped = false
  let paren = 0
  let bracket = 0
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === quote) quote = null
    } else if (ch === "'" || ch === '"') quote = ch
    else if (ch === '(') paren += 1
    else if (ch === ')' && paren > 0) paren -= 1
    else if (ch === '[') bracket += 1
    else if (ch === ']' && bracket > 0) bracket -= 1
    else {
      const result = onChar(ch, i, paren, bracket)
      if (result !== undefined) return result
    }
  }
  return -1
}

export function splitTopLevel(text, match) {
  const parts = []
  let start = 0
  scanCss(text, (ch, i, paren, bracket) => {
    if (paren === 0 && bracket === 0 && match(ch)) {
      const piece = text.slice(start, i).trim()
      if (piece) parts.push(piece)
      start = i + 1
    }
  })
  const tail = text.slice(start).trim()
  if (tail) parts.push(tail)
  return parts
}

/** Strip CSS comments outside strings while preserving newlines for exact line reporting. */
export const stripCssComments = (source) =>
  source.replace(/(['"])(?:\\[\s\S]|(?!\1)[^\\])*\1|\/\*[\s\S]*?\*\//g, (match, quote) =>
    quote ? match : match.replace(/[^\n]/g, ' '),
  )

function parseAtRule(raw, line, children) {
  const m = /^@([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(raw)
  return m
    ? { type: 'at-rule', name: m[1].toLowerCase(), prelude: (m[2] ?? '').trim(), line, children }
    : null
}

export function parseCssBlock(text, startIndex = 0) {
  const children = []
  let i = startIndex
  while (i < text.length) {
    while (i < text.length && /\s/.test(text[i])) i += 1
    if (i >= text.length || text[i] === '}') return { children, nextIndex: i + 1 }

    const end = scanCss(
      text,
      (ch, idx, p, b) => (p === 0 && b === 0 && '{;}'.includes(ch) ? idx : undefined),
      i,
    )
    const stop = end === -1 ? text.length : end
    const term = text[stop] ?? ''
    const raw = text.slice(i, stop).trim()
    const line = lineNumberAt(text, i)

    if (term === '{') {
      const body = parseCssBlock(text, stop + 1)
      const node = raw.startsWith('@')
        ? parseAtRule(raw, line, body.children)
        : raw
          ? { type: 'rule', selector: raw, line, children: body.children }
          : null
      if (node) children.push(node)
      i = body.nextIndex
      continue
    }
    if (raw.startsWith('@')) {
      const node = parseAtRule(raw, line, null)
      if (node) children.push(node)
    } else if (raw) {
      const colon = scanCss(raw, (ch, idx, p, b) =>
        p === 0 && b === 0 && ch === ':' ? idx : undefined,
      )
      if (colon !== -1) {
        const rawProp = raw.slice(0, colon).trim()
        children.push({
          type: 'decl',
          prop: rawProp.startsWith('--') ? rawProp : rawProp.toLowerCase(),
          value: raw.slice(colon + 1).trim(),
          line,
        })
      }
    }
    if (term === '}') return { children, nextIndex: stop + 1 }
    i = stop + 1
  }
  return { children, nextIndex: i }
}

export function walkCss(nodes, visitor, ancestors = []) {
  for (const node of nodes) {
    visitor(node, ancestors)
    if (!node.children) continue
    ancestors.push(node)
    walkCss(node.children, visitor, ancestors)
    ancestors.pop()
  }
}

export function stripTailwindVariants(token) {
  let lastColon = -1
  scanCss(token, (ch, i, p, b) => {
    if (p === 0 && b === 0 && ch === ':') lastColon = i
  })
  return (lastColon === -1 ? token : token.slice(lastColon + 1)).replace(/^!|!$/g, '')
}

function extractClasses(text, topLevelOnly = false) {
  const found = []
  scanCss(text, (ch, i, paren, bracket) => {
    if (ch === '.' && bracket === 0 && (!topLevelOnly || paren === 0)) {
      const match = /^([a-zA-Z_-][a-zA-Z0-9_-]*)/.exec(text.slice(i + 1))
      if (match) found.push(match[1])
    }
  })
  return found
}

export function analyzeSelector(selector, isStateClass) {
  const referenced = new Set()
  const bareDefined = new Set()
  const singleSegmentDefined = new Set()
  const topLevel = new Set()
  for (const item of splitTopLevel(selector, (ch) => ch === ',')) {
    const bare = /^\.([a-zA-Z_-][a-zA-Z0-9_-]*)$/.exec(item)?.[1]
    if (bare && !isStateClass(bare)) bareDefined.add(bare)
    for (const cls of extractClasses(item, false)) referenced.add(cls)
    const segments = splitTopLevel(item, (ch) => /[\s>+~]/.test(ch))
    for (const seg of segments) {
      const nonState = extractClasses(seg, true).filter((cls) => !isStateClass(cls))
      for (const cls of nonState) topLevel.add(cls)
      if (segments.length === 1 && nonState.length === 1) singleSegmentDefined.add(nonState[0])
    }
  }
  return { referenced, bareDefined, singleSegmentDefined, topLevel }
}

const propKey = (prop) => (prop.key?.type === 'Identifier' ? prop.key.name : prop.key?.value)

function extractClassTokensFromAstNode(node, out, sourceText) {
  if (!node) return
  const push = (text, start) => {
    const line = lineNumberAt(sourceText, start)
    for (const token of text.split(/\s+/)) if (token) out.push({ token, line })
  }
  switch (node.type) {
    case 'Literal':
      if (typeof node.value === 'string') push(node.value, node.start)
      return
    case 'TemplateLiteral':
      node.quasis.forEach((quasi, i) => {
        const cooked = quasi.value?.cooked ?? ''
        if (!cooked) return
        const line = lineNumberAt(sourceText, quasi.start)
        const parts = cooked.trim().split(/\s+/).filter(Boolean)
        const start = i > 0 && !/^\s/.test(cooked) ? 1 : 0
        const end =
          i < node.expressions.length && !/\s$/.test(cooked) ? parts.length - 1 : parts.length
        for (let p = start; p < end; p += 1) out.push({ token: parts[p], line })
      })
      for (const expr of node.expressions) extractClassTokensFromAstNode(expr, out, sourceText)
      return
    case 'ConditionalExpression':
      extractClassTokensFromAstNode(node.consequent, out, sourceText)
      extractClassTokensFromAstNode(node.alternate, out, sourceText)
      return
    case 'LogicalExpression':
      if (node.operator !== '&&') extractClassTokensFromAstNode(node.left, out, sourceText)
      extractClassTokensFromAstNode(node.right, out, sourceText)
      return
    case 'BinaryExpression':
      if (node.operator === '+') {
        extractClassTokensFromAstNode(node.left, out, sourceText)
        extractClassTokensFromAstNode(node.right, out, sourceText)
      }
      return
    case 'ArrayExpression':
      for (const el of node.elements) {
        if (el && el.type !== 'SpreadElement') extractClassTokensFromAstNode(el, out, sourceText)
      }
      return
    case 'ObjectExpression':
      for (const prop of node.properties) {
        if (prop.type !== 'Property' || prop.computed) continue
        const key = propKey(prop)
        if (typeof key === 'string') push(key, prop.key.start)
      }
      return
    case 'CallExpression':
      if (
        node.callee?.type === 'MemberExpression' &&
        node.callee.property?.type === 'Identifier' &&
        (node.callee.property.name === 'join' || node.callee.property.name === 'filter')
      ) {
        extractClassTokensFromAstNode(node.callee.object, out, sourceText)
      } else {
        for (const arg of node.arguments) {
          if (arg.type !== 'SpreadElement') extractClassTokensFromAstNode(arg, out, sourceText)
        }
      }
  }
}

export function extractTsxStyleInfo(filePath, sourceText) {
  const tokens = []
  const cssTokenLiterals = new Set()
  const nativeDialogLines = []
  const parsed = parseSync(filePath, sourceText)
  if (parsed.errors.length > 0) {
    return { tokens, cssTokenLiterals, nativeDialogLines, parseError: parsed.errors[0] }
  }
  const collectCssTokens = (text) => {
    for (const m of text.matchAll(CSS_TOKEN_LITERAL_RE)) cssTokenLiterals.add(m[0])
  }
  const walkValues = (node) => {
    if (node?.type === 'ObjectExpression') {
      for (const prop of node.properties) if (prop.type === 'Property') walkValues(prop.value)
    } else extractClassTokensFromAstNode(node, tokens, sourceText)
  }
  new Visitor({
    JSXOpeningElement(node) {
      if (node.name?.type === 'JSXIdentifier' && node.name.name === 'dialog') {
        nativeDialogLines.push(lineNumberAt(sourceText, node.start))
      }
    },
    Literal(node) {
      if (typeof node.value === 'string' && node.value.includes('--')) collectCssTokens(node.value)
    },
    TemplateElement(node) {
      const cooked = node.value?.cooked
      if (typeof cooked === 'string' && cooked.includes('--')) collectCssTokens(cooked)
    },
    JSXAttribute(node) {
      const name = node.name?.type === 'JSXIdentifier' ? node.name.name : null
      if (name !== 'className' && name !== 'class') return
      const target =
        node.value?.type === 'JSXExpressionContainer' ? node.value.expression : node.value
      extractClassTokensFromAstNode(target, tokens, sourceText)
    },
    CallExpression(node) {
      if (node.callee?.type !== 'Identifier') return
      if (node.callee.name === 'cn') {
        for (const arg of node.arguments) {
          if (arg.type !== 'SpreadElement') extractClassTokensFromAstNode(arg, tokens, sourceText)
        }
      } else if (node.callee.name === 'cva') {
        extractClassTokensFromAstNode(node.arguments[0], tokens, sourceText)
        if (node.arguments[1]?.type !== 'ObjectExpression') return
        for (const prop of node.arguments[1].properties) {
          if (prop.type !== 'Property' || prop.computed) continue
          const key = propKey(prop)
          if (key === 'variants') walkValues(prop.value)
          else if (key === 'compoundVariants' && prop.value?.type === 'ArrayExpression') {
            for (const item of prop.value.elements) {
              if (item?.type !== 'ObjectExpression') continue
              for (const field of item.properties) {
                if (
                  field.type === 'Property' &&
                  !field.computed &&
                  /^(?:class|className)$/.test(String(propKey(field)))
                ) {
                  extractClassTokensFromAstNode(field.value, tokens, sourceText)
                }
              }
            }
          }
        }
      }
    },
  }).visit(parsed.program)
  return { tokens, cssTokenLiterals, nativeDialogLines, parseError: null }
}
