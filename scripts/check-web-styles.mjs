import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, extname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync, Visitor } from 'oxc-parser'
import { webModuleDependencies } from './check-web-modules.mjs'

const STYLE_DEPENDENCIES = new Map(
  [...webModuleDependencies].map(([mod, deps]) => [
    mod,
    mod === 'styles' ? [] : [...new Set(['styles', ...deps])],
  ]),
)
const BASE_MODULES = new Set(['styles', 'components'])
const REGISTERED_MODULES = [...STYLE_DEPENDENCIES.keys()]
  .filter((name) => name !== 'entry')
  .sort((a, b) => b.length - a.length)

/**
 * Bidirectional ratchet allowlist for pre-existing cross-feature CSS class debt.
 * Base layers (`styles`, `components`) have ZERO exemptions. Any new cross-module
 * reference or stale entry already burned down fails immediately.
 */
const LEGACY_CROSS_MODULE_GROUPS = {
  // WorkspaceRail / sidebar shell styles live in app/shell/shell.css
  'features/chat -> app': `
    sidebar sidebar-search sidebar-toggle workspace-rail workspace-rail-action-slot
    workspace-rail-add-project workspace-rail-brand workspace-rail-brand-slot
    workspace-rail-btn workspace-rail-compose workspace-rail-divider workspace-rail-dot
    workspace-rail-footer workspace-rail-group workspace-rail-projects
    workspace-rail-tooltip workspace-rail-tooltip-detail workspace-rail-tooltip-label
  `,
  'features/mcp -> features/chat': 'composer project-field-label',
  // Step 2 candidates: shared source list / form / status primitives
  'features/mcp -> features/models': `
    catalog-empty connection-checkbox connection-field connection-fields connection-form
    connection-pane field-control field-error field-hint form-actions form-footer
    model-catalog-scroll model-hint model-rows model-search models-empty models-list-body
    password-field provider-delete-action source-add-trigger source-back-btn
    source-breadcrumb source-breadcrumb-sep source-detail source-detail-body
    source-detail-header source-detail-status source-empty-box source-empty-hint
    source-empty-note source-empty-title source-header-actions source-inline-banner
    source-list-count source-list-header source-list-heading source-list-section
    source-row source-row-actions source-row-chevron source-row-main source-row-meta
    source-row-name source-rows source-status-dot source-toolbar
  `,
  // Step 2 candidates: Switch, SegmentedControl, SettingsPane, FormRow, InlineStatus
  'features/mcp -> features/settings': `
    inline-status segmented-control settings-action-label settings-footer
    settings-pane-body settings-pane-close settings-pane-header settings-pane-title
    settings-row settings-row-label settings-switch settings-switch-thumb
  `,
  'features/models -> features/settings': `
    inline-status settings-action-label settings-footer settings-pane-body
    settings-pane-close settings-pane-header settings-pane-title settings-row
    settings-row-hint settings-row-info settings-row-label settings-rows
  `,
}

export const LEGACY_CROSS_MODULE_CLASSES = new Set(
  Object.entries(LEGACY_CROSS_MODULE_GROUPS).flatMap(([edge, classes]) =>
    classes
      .trim()
      .split(/\s+/)
      .map((cls) => `${edge} (.${cls})`),
  ),
)

const words = (text) => text.split(' ')
const REQUIRED_ELEVATION_LEVELS = words('xs sm md lg xl')
const REQUIRED_RADIUS_TOKENS = words(
  '--radius-2xs --radius-xs --radius-sm --radius-md --radius-lg --radius-xl --radius-2xl --radius-composer --radius-composer-home',
)
const REQUIRED_Z_TOKENS = words(
  '--z-base --z-sticky --z-edge --z-rail --z-float --z-header --z-resizer --z-dropdown --z-popover --z-menu --z-tooltip',
)
const REQUIRED_EASE_TOKENS = words('--ease-standard --ease-panel')
const REQUIRED_MOTION_TOKENS = words(
  '--duration-fast --duration-normal --duration-panel --duration-slow --motion-fast --motion-panel --sidebar-motion',
)
const ALLOWED_DURATION_UTILITIES = new Set(words('0 100 150'))
const ALLOWED_EXACT_RADII = new Set([
  ...words('0 0px 1px 9999px 50% inherit initial unset'),
  '18px 18px 5px 18px',
])
const ANIMATION_KEYWORDS = new Set(
  words(
    'none initial inherit unset revert normal reverse alternate alternate-reverse forwards backwards both running paused infinite linear ease ease-in ease-out ease-in-out step-start step-end auto allow-discrete',
  ),
)
const STATE_CLASS_NAMES = new Set(words('dark active open selected disabled'))

const RAW_PALETTE_CLASS_RE =
  /^(?:text|bg|border|border-[trblxyse]|ring|outline|fill|stroke|accent|caret|decoration|divide|from|via|to|shadow)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?:\/[\w.[\]%]+)?$/
const ARBITRARY_COLOR_CLASS_RE =
  /^(?:text|bg|border|border-[trblxyse]|ring|outline|fill|stroke|accent|caret|decoration|divide|from|via|to|shadow)-\[(?:#|rgba?\(|hsla?\(|hwb\(|lab\(|lch\(|oklab\(|oklch\()/i
const DISALLOWED_WEIGHT_CLASS_RE =
  /^(?:font-(?:thin|extralight|light|bold|extrabold|black)|font-\[\d+\])$/
const BARE_ROUNDED_CLASS_RE = /^rounded(?:-(?:t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?$/
const ARBITRARY_ROUNDED_CLASS_RE = /^rounded(?:-(?:t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?-\[(.+)\]$/
const BORDER_RADIUS_PROP_RE =
  /^(?:border-radius|border-(?:top|bottom|start|end)-(?:left|right|start|end)-radius)$/

const portable = (filePath) => filePath.split(sep).join('/')
const isStateClass = (cls) => /^(?:is|has)-/.test(cls) || STATE_CLASS_NAMES.has(cls)
const compact = (text) => text.replace(/\s+/g, ' ').trim()
const stripImportant = (value) => value.replace(/!important\s*$/i, '').trim()
const propKey = (prop) => (prop.key?.type === 'Identifier' ? prop.key.name : prop.key?.value)

function lineNumberAt(text, offset) {
  let line = 1
  for (let i = 0, limit = Math.min(offset, text.length); i < limit; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1
  }
  return line
}

function moduleOf(sourceDirectory, filePath) {
  const dir = portable(relative(sourceDirectory, dirname(filePath)))
  return dir
    ? (REGISTERED_MODULES.find((name) => dir === name || dir.startsWith(`${name}/`)) ?? dir)
    : 'entry'
}

function collectFiles(sourceDirectory, extensions) {
  const files = []
  for (const entry of readdirSync(sourceDirectory, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && extensions.has(extname(entry.name).toLowerCase())) {
      files.push(realpathSync(resolve(entry.parentPath, entry.name)))
    }
  }
  return files.sort()
}

/** Walk CSS text outside string literals while tracking paren/bracket depth. */
function scanCss(text, onChar, start = 0) {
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

function splitTopLevel(text, match) {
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
const stripCssComments = (source) =>
  source.replace(/(['"])(?:\\[\s\S]|(?!\1)[^\\])*\1|\/\*[\s\S]*?\*\//g, (match, quote) =>
    quote ? match : match.replace(/[^\n]/g, ' '),
  )

function parseAtRule(raw, line, children) {
  const m = /^@([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(raw)
  return m
    ? { type: 'at-rule', name: m[1].toLowerCase(), prelude: (m[2] ?? '').trim(), line, children }
    : null
}

function parseCssBlock(text, startIndex = 0) {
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

function walkCss(nodes, visitor, ancestors = []) {
  for (const node of nodes) {
    visitor(node, ancestors)
    if (!node.children) continue
    ancestors.push(node)
    walkCss(node.children, visitor, ancestors)
    ancestors.pop()
  }
}

function stripTailwindVariants(token) {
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

function analyzeSelector(selector) {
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

function extractTsxClassTokens(filePath, sourceText) {
  const tokens = []
  const parsed = parseSync(filePath, sourceText)
  if (parsed.errors.length > 0) return { tokens, parseError: parsed.errors[0] }
  const walkValues = (node) => {
    if (node?.type === 'ObjectExpression') {
      for (const prop of node.properties) if (prop.type === 'Property') walkValues(prop.value)
    } else extractClassTokensFromAstNode(node, tokens, sourceText)
  }
  new Visitor({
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
  return { tokens, parseError: null }
}

function hasHardcodedColor(prop, value) {
  let check = value.replace(/url\([^)]*\)/gi, '')
  if (prop === 'mask-image' || prop === '-webkit-mask-image') {
    check = check
      .replace(/#000(?:000)?\b/gi, '')
      .replace(/rgb\(\s*0\s+0\s+0(?:\s*\/\s*[\d.]+%?)?\s*\)/gi, '')
      .replace(/rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*[\d.]+\s*\)/gi, '')
  }
  return (
    /#[0-9a-fA-F]{3,8}\b/.exec(check)?.[0] ??
    /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\s*\(/i.exec(check)?.[0].trim() ??
    null
  )
}

function isAllowedBorderRadiusValue(value) {
  const normalized = compact(value)
  if (ALLOWED_EXACT_RADII.has(normalized)) return true
  let hasVar = false
  for (const token of splitTopLevel(normalized, (ch) => /\s/.test(ch))) {
    if (token === '/' || token === '0' || token === '0px' || token === '9999px') continue
    if (
      /^var\(--[a-z0-9-]+(?:,[^)]+)?\)$/i.test(token) ||
      /^(?:calc|min|max|clamp)\([\s\S]*var\(--[\s\S]*\)$/i.test(token)
    ) {
      hasVar = true
      continue
    }
    return false
  }
  return hasVar
}

function isAllowedBoxShadowLayer(layer) {
  const v = compact(layer)
  return (
    /^(?:none|inherit|initial|unset)$/.test(v) ||
    /^var\(--elevation-(?:xs|sm|md|lg|xl)\)$/.test(v) ||
    /^inset\s+/i.test(v) ||
    /^0(?:px)?\s+0(?:px)?\s+0(?:px)?\s+/.test(v) ||
    /^0(?:px)?\s+1px\s+0(?:px)?\s+var\(--/.test(v) ||
    /^0(?:px)?\s+\d+(?:\.\d+)?px\s+\d+(?:\.\d+)?px(?:\s+-?\d+(?:\.\d+)?px)?\s+var\(--scroll-shadow\)$/.test(
      v,
    )
  )
}

/** Check frontend design tokens, base-layer isolation, @keyframes ownership and cross-module CSS boundaries. */
export function checkWebStyles(
  root,
  { legacyCrossModuleClasses = LEGACY_CROSS_MODULE_CLASSES } = {},
) {
  root = realpathSync(root)
  const sourceDirectory = realpathSync(resolve(root, 'apps/web/src'))
  const display = (file) => portable(relative(root, file))
  const relFromSrc = (file) => portable(relative(sourceDirectory, file))
  const violations = []
  const fail = (loc, msg) => violations.push(`${loc}: ${msg}`)

  const parsedCssByRel = new Map()
  for (const file of collectFiles(sourceDirectory, new Set(['.css']))) {
    const rel = relFromSrc(file)
    parsedCssByRel.set(rel, {
      file,
      rel,
      module: moduleOf(sourceDirectory, file),
      ast: parseCssBlock(stripCssComments(readFileSync(file, 'utf8'))).children,
    })
  }

  // --- Rule 1 & base token invariants (theme.css + global.css) ---
  const themeEntry = parsedCssByRel.get('styles/theme.css')
  if (!themeEntry) fail('apps/web/src/styles/theme.css', '缺少主题令牌文件')
  else {
    const varsBySel = new Map()
    for (const node of themeEntry.ast) {
      const sel = node.type === 'rule' ? compact(node.selector) : ''
      if (sel !== ':root' && sel !== ':root.dark') continue
      varsBySel.set(
        sel,
        new Set(
          node.children
            .filter((c) => c.type === 'decl' && c.prop.startsWith('--'))
            .map((c) => c.prop),
        ),
      )
    }
    const [light, dark] = [varsBySel.get(':root'), varsBySel.get(':root.dark')]
    if (!light || !dark)
      fail('apps/web/src/styles/theme.css', '必须同时声明 :root 与 :root.dark 主题块')
    else {
      for (const t of light)
        if (!dark.has(t)) fail('apps/web/src/styles/theme.css', `:root.dark 缺少浅色变量 "${t}"`)
      for (const t of dark)
        if (!light.has(t)) fail('apps/web/src/styles/theme.css', `:root 缺少深色变量 "${t}"`)
      for (const l of REQUIRED_ELEVATION_LEVELS) {
        const t = `--elevation-${l}`
        if (!light.has(t) || !dark.has(t))
          fail('apps/web/src/styles/theme.css', `缺少深浅色对称悬浮阴影变量 "${t}"`)
      }
    }
    walkCss(themeEntry.ast, (node) => {
      if (node.type === 'decl' && /var\(--badge-/.test(node.value)) {
        fail(`${display(themeEntry.file)}:${node.line}`, 'theme.css 禁止自引用 var(--badge-*)')
      }
    })
  }

  const declaredZTokens = new Set()
  const globalEntry = parsedCssByRel.get('styles/global.css')
  if (!globalEntry) fail('apps/web/src/styles/global.css', '缺少全局令牌文件')
  else {
    const themeStatic = new Map()
    const themeInline = new Map()
    const baseRoot = new Map()
    walkCss(globalEntry.ast, (node, ancestors) => {
      if (node.type !== 'decl' || !node.prop.startsWith('--')) return
      const parent = ancestors[ancestors.length - 1]
      const grandParent = ancestors[ancestors.length - 2]
      if (parent?.type === 'at-rule' && parent.name === 'theme') {
        if (parent.prelude === '') themeStatic.set(node.prop, node.value)
        else if (parent.prelude === 'inline') themeInline.set(node.prop, node.value)
      }
      const inBase = ancestors.some(
        (a) => a.type === 'at-rule' && a.name === 'layer' && a.prelude === 'base',
      )
      if (
        inBase &&
        parent?.type === 'rule' &&
        compact(parent.selector) === ':root' &&
        grandParent?.name !== 'media'
      ) {
        baseRoot.set(node.prop, node.value)
        if (node.prop.startsWith('--radius-')) {
          fail(
            `apps/web/src/styles/global.css:${node.line}`,
            `@layer base :root 禁止重复声明 "${node.prop}"（圆角单一来源位于 @theme）`,
          )
        }
      }
      if (node.prop.startsWith('--z-')) declaredZTokens.add(node.prop)
    })
    const requireAll = (bag, tokens, label) => {
      for (const t of tokens)
        if (!bag.has(t)) fail('apps/web/src/styles/global.css', `${label} "${t}"`)
    }
    requireAll(themeStatic, REQUIRED_RADIUS_TOKENS, '@theme 块缺少圆角单一来源令牌')
    requireAll(themeStatic, REQUIRED_EASE_TOKENS, '@theme 块缺少缓动令牌')
    requireAll(baseRoot, REQUIRED_MOTION_TOKENS, ':root 缺少动效令牌')
    requireAll(declaredZTokens, REQUIRED_Z_TOKENS, ':root 缺少层级令牌')
    for (const l of REQUIRED_ELEVATION_LEVELS) {
      const expected = `var(--elevation-${l})`
      if (themeInline.get(`--shadow-${l}`) !== expected) {
        fail(
          'apps/web/src/styles/global.css',
          `@theme inline 必须将 "--shadow-${l}" 映射为 "${expected}"`,
        )
      }
    }
  }

  // --- Index @keyframes & 3-tier CSS class ownership ---
  const keyframesByRel = new Map()
  const sharedKeyframes = new Set()
  const bareOwners = new Map()
  const singleOwners = new Map()
  const fallbackOwners = new Map()
  const cssSelectorRefs = []
  const addOwner = (map, cls, mod) => {
    const set = map.get(cls) ?? new Set()
    set.add(mod)
    map.set(cls, set)
  }

  for (const entry of parsedCssByRel.values()) {
    const localKf = new Set()
    keyframesByRel.set(entry.rel, localKf)
    walkCss(entry.ast, (node, ancestors) => {
      if (node.type === 'at-rule' && node.name === 'keyframes') {
        const name = node.prelude.split(/\s+/)[0]
        if (name) {
          localKf.add(name)
          if (entry.rel === 'styles/primitives.css') sharedKeyframes.add(name)
        }
      } else if (node.type === 'at-rule' && node.name === 'utility') {
        const name = node.prelude.split(/\s+/)[0]
        if (name) addOwner(bareOwners, name, entry.module)
      } else if (
        node.type === 'rule' &&
        !ancestors.some((a) => a.type === 'at-rule' && a.name === 'keyframes')
      ) {
        const inConditional = ancestors.some(
          (a) => a.type === 'at-rule' && /^(?:media|supports|starting-style)$/.test(a.name),
        )
        const { referenced, bareDefined, singleSegmentDefined, topLevel } = analyzeSelector(
          node.selector,
        )
        if (!inConditional) {
          for (const cls of bareDefined) addOwner(bareOwners, cls, entry.module)
          for (const cls of singleSegmentDefined) addOwner(singleOwners, cls, entry.module)
        }
        for (const cls of topLevel) addOwner(fallbackOwners, cls, entry.module)
        if (referenced.size > 0) {
          cssSelectorRefs.push({
            file: entry.file,
            module: entry.module,
            line: node.line,
            referenced,
          })
        }
      }
    })
  }

  const classOwners = new Map()
  for (const [cls, mods] of bareOwners) {
    classOwners.set(cls, mods)
    if (mods.size > 1) {
      const list = [...mods].sort().join(', ')
      fail(
        'apps/web/src',
        mods.has('styles')
          ? `基础层 styles 与业务模块重复声明顶层样式类名 ".${cls}" (${list})，禁止基础层反依赖或业务层全局覆写基础原语`
          : `多个模块重复声明顶层样式类名 ".${cls}" (${list})`,
      )
    }
  }
  for (const map of [singleOwners, fallbackOwners]) {
    for (const [cls, mods] of map) if (!classOwners.has(cls)) classOwners.set(cls, mods)
  }

  // --- Shared utility token validator (Rules 2-7 in @apply & TSX) ---
  const checkUtilityToken = (rawToken, loc) => {
    const token = stripTailwindVariants(rawToken)
    if (!token) return
    if (RAW_PALETTE_CLASS_RE.test(token) || ARBITRARY_COLOR_CLASS_RE.test(token)) {
      fail(loc, `禁止使用裸调色板或硬编码颜色工具类 "${rawToken}"`)
    }
    if (DISALLOWED_WEIGHT_CLASS_RE.test(token)) {
      fail(
        loc,
        `禁止使用非主阶梯字重工具类 "${rawToken}"（仅允许 font-normal / font-medium / font-semibold）`,
      )
    }
    if (BARE_ROUNDED_CLASS_RE.test(token)) {
      fail(
        loc,
        `禁止使用裸 "${rawToken}"（请显式使用 rounded-2xs / rounded-xs / rounded-sm / rounded-md / rounded-lg / rounded-xl）`,
      )
    } else {
      const arb = ARBITRARY_ROUNDED_CLASS_RE.exec(token)?.[1].trim()
      if (arb && arb !== '1px' && arb !== 'inherit') {
        fail(loc, `禁止使用任意圆角工具类 "${rawToken}"（请改用 @theme 语义圆角刻度）`)
      }
    }
    if (/^shadow-\[/.test(token))
      fail(loc, `禁止使用任意阴影工具类 "${rawToken}"（请改用 shadow-xs..xl）`)
    if (/^-?z-(?:\d+|\[-?\d+\])$/.test(token)) {
      fail(loc, `禁止使用裸层级工具类 "${rawToken}"（请改用 global.css 声明的 --z-* 令牌）`)
    } else {
      const zVar = /^z-(?:\(|\[var\()(--z-[a-z0-9-]+)(?:\)|\)\])$/.exec(token)?.[1]
      if (zVar && !declaredZTokens.has(zVar))
        fail(loc, `引用了未在 global.css 中声明的层级令牌 "${zVar}"`)
    }
    const dur = /^duration-(\d+)$/.exec(token)?.[1]
    if (dur && !ALLOWED_DURATION_UTILITIES.has(dur)) {
      fail(
        loc,
        `禁止使用刻度外动效时长工具类 "${rawToken}"（仅允许 duration-0 / duration-100 / duration-150）`,
      )
    } else if (
      /^duration-\[\d+(?:\.\d+)?m?s\]$/.test(token) &&
      !/^duration-\[0m?s\]$/.test(token)
    ) {
      fail(loc, `禁止使用任意动效时长工具类 "${rawToken}"（请改用 --duration-* 令牌）`)
    }
  }

  // --- Per-CSS-file validation (Rules 1-8a) ---
  for (const entry of parsedCssByRel.values()) {
    const isTheme = entry.rel === 'styles/theme.css'
    const isGlobal = entry.rel === 'styles/global.css'
    const isSidebar = entry.rel === 'features/chat/styles/sidebar.css'
    const localKf = keyframesByRel.get(entry.rel) ?? new Set()

    walkCss(entry.ast, (node, ancestors) => {
      const loc = `${display(entry.file)}:${node.line}`
      if (node.type === 'rule') {
        if (!isTheme && !isGlobal && /:root\.dark\b/.test(node.selector)) {
          fail(loc, ':root.dark 仅允许出现在 styles/theme.css 与 styles/global.css')
        }
        return
      }
      if (node.type === 'at-rule' && node.name === 'apply') {
        for (const token of node.prelude.split(/\s+/)) if (token) checkUtilityToken(token, loc)
        return
      }
      if (node.type !== 'decl') return

      const hasAncestor = (pred) => ancestors.some(pred)
      const inFontFace = hasAncestor((a) => a.type === 'at-rule' && a.name === 'font-face')
      const inThemeInline = hasAncestor(
        (a) => a.type === 'at-rule' && a.name === 'theme' && a.prelude === 'inline',
      )
      const inGlobalRoot =
        isGlobal &&
        hasAncestor((a) => a.type === 'rule' && /^:root(?:\.dark)?$/.test(compact(a.selector)))
      const cleanedVal = stripImportant(node.value)

      if (!isTheme && !isSidebar && /--badge-[a-z-]+/.test(`${node.prop} ${node.value}`)) {
        fail(
          loc,
          '--badge-* 项目色标变量仅允许出现在 styles/theme.css 与 features/chat/styles/sidebar.css',
        )
      }
      if (!isTheme) {
        const rawColor = hasHardcodedColor(node.prop, node.value)
        if (rawColor)
          fail(loc, `禁止在 theme.css 之外硬编码颜色 "${rawColor}"（属性 ${node.prop}）`)
      }
      if (
        node.prop === 'font-weight' &&
        !inFontFace &&
        !inGlobalRoot &&
        /^\d+(?:\s+\d+)?$/.test(node.value)
      ) {
        fail(loc, `禁止直接书写数值字重 "font-weight: ${node.value}"（请使用 var(--weight-*)）`)
      }
      if (BORDER_RADIUS_PROP_RE.test(node.prop) && !isAllowedBorderRadiusValue(node.value)) {
        fail(
          loc,
          `禁止使用非刻度圆角 "${node.prop}: ${node.value}"（请改用 var(--radius-*) 或合法白名单值）`,
        )
      }
      if (!inThemeInline && /var\(--shadow-(?:xs|sm|md|lg|xl)\b/.test(node.value)) {
        fail(loc, `CSS 中请引用 var(--elevation-*) 而非 var(--shadow-*)（${node.prop}）`)
      }
      if (!isTheme && node.prop === 'box-shadow') {
        for (const layer of splitTopLevel(node.value, (ch) => ch === ',')) {
          if (!isAllowedBoxShadowLayer(layer))
            fail(loc, `禁止直接书写非令牌投影 "${layer}"（请改用 var(--elevation-xs..xl)）`)
        }
      }
      if (node.prop === 'z-index' && /^-?\d+$/.test(cleanedVal)) {
        fail(loc, `禁止直接书写裸 z-index 数值 "${cleanedVal}"（请改用 var(--z-*)）`)
      }
      for (const m of node.value.matchAll(/var\((--z-[a-z0-9-]+)\)/g)) {
        if (!declaredZTokens.has(m[1]))
          fail(loc, `引用了未在 global.css 中声明的层级令牌 "${m[1]}"`)
      }
      if (
        !inGlobalRoot &&
        /^(?:transition|animation)(?:-duration)?$/.test(node.prop) &&
        cleanedVal !== 'none'
      ) {
        const isAnim = node.prop.startsWith('animation')
        for (const m of cleanedVal.matchAll(/\b(\d+(?:\.\d+)?)(ms|s)\b/gi)) {
          const amount = Number.parseFloat(m[1])
          if (amount === 0 || (isAnim && m[2].toLowerCase() === 's' && amount >= 1)) continue
          fail(
            loc,
            `禁止在 ${node.prop} 中使用刻度外时长 "${m[0]}"（请改用 var(--duration-*) / var(--motion-*)）`,
          )
          break
        }
      }
      if (
        (node.prop === 'animation' || node.prop === 'animation-name') &&
        cleanedVal &&
        cleanedVal !== 'none'
      ) {
        for (const layer of splitTopLevel(cleanedVal, (ch) => ch === ',')) {
          const parts =
            node.prop === 'animation-name' ? [layer] : splitTopLevel(layer, (ch) => /\s/.test(ch))
          for (const part of parts) {
            if (
              ANIMATION_KEYWORDS.has(part) ||
              part.includes('(') ||
              /^[+-]?(?:\d|\.\d)/.test(part) ||
              !/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(part)
            ) {
              continue
            }
            if (!localKf.has(part) && !sharedKeyframes.has(part)) {
              fail(
                loc,
                `动画引用了跨文件私有或未定义的 @keyframes "${part}"（跨文件复用必须沉淀至 styles/primitives.css）`,
              )
            }
          }
        }
      }
    })
  }

  // --- Base-layer isolation & cross-module bidirectional ratchet (Rules 8b & 9) ---
  const observedLegacyKeys = new Set()
  const checkClassReference = (className, fromModule, loc) => {
    if (isStateClass(className)) return
    const owners = classOwners.get(className)
    if (!owners || owners.size === 0 || owners.has(fromModule)) return
    const allowed = STYLE_DEPENDENCIES.get(fromModule) ?? []
    if ([...owners].some((owner) => allowed.includes(owner))) return

    const edgeKey = `${fromModule} -> ${[...owners].sort().join('|')} (.${className})`
    if (BASE_MODULES.has(fromModule)) fail(loc, `禁止基础层反向依赖上层样式类名 ${edgeKey}`)
    else if (legacyCrossModuleClasses.has(edgeKey)) observedLegacyKeys.add(edgeKey)
    else fail(loc, `不允许的跨模块样式类名引用 ${edgeKey}`)
  }

  for (const ref of cssSelectorRefs) {
    const loc = `${display(ref.file)}:${ref.line}`
    for (const cls of ref.referenced) checkClassReference(cls, ref.module, loc)
  }

  for (const file of collectFiles(sourceDirectory, new Set(['.ts', '.tsx']))) {
    const rel = relFromSrc(file)
    if (rel.endsWith('.d.ts') || rel.startsWith('api/generated/')) continue
    const sourceText = readFileSync(file, 'utf8')
    const mod = moduleOf(sourceDirectory, file)
    const { tokens, parseError } = extractTsxClassTokens(file, sourceText)
    if (parseError) {
      fail(
        `${display(file)}:${lineNumberAt(sourceText, parseError.labels?.[0]?.start ?? 0)}`,
        `无法解析源码 (${parseError.message})`,
      )
      continue
    }
    for (const { token, line } of tokens) {
      const loc = `${display(file)}:${line}`
      checkUtilityToken(token, loc)
      checkClassReference(token, mod, loc)
    }
  }

  for (const key of legacyCrossModuleClasses) {
    if (!observedLegacyKeys.has(key)) {
      fail(
        'scripts/check-web-styles.mjs',
        `存量跨模块样式豁免已失效，请从 LEGACY_CROSS_MODULE_CLASSES 中移除 "${key}"`,
      )
    }
  }
  return violations
}

if (import.meta.main) {
  const violations = checkWebStyles(fileURLToPath(new URL('../', import.meta.url)))
  if (violations.length) {
    console.error(violations.join('\n'))
    process.exitCode = 1
  } else console.log('前端样式与设计令牌检查通过')
}
