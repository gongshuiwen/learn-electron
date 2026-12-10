import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, extname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  addToMapSet,
  analyzeSelector,
  compact,
  extractTsxStyleInfo,
  lineNumberAt,
  parseCssBlock,
  splitTopLevel,
  stripCssComments,
  stripImportant,
  stripTailwindVariants,
  walkCss,
} from './style-parser.mjs'
import { webModuleDependencies } from './web-modules.mjs'

const BASE_MODULES = new Set(['styles', 'components'])
const REGISTERED_MODULES = [...webModuleDependencies.keys()]
  .filter((name) => name !== 'entry')
  .sort((a, b) => b.length - a.length)
const UNLAYERED_EXEMPT_FILES = new Set(['styles/theme.css', 'styles/global.css'])

/** Single-stylesheet line cap (excluding font declarations) to prevent monolith regressions. */
export const MAX_CSS_FILE_LINES = 1000
/** Single-theme custom property cap in theme.css to prevent parallel alias bloat. */
export const MAX_THEME_TOKENS = 100

const words = (text) => text.split(' ')
const REQUIRED_THEME_RESETS = words('--color-* --radius-* --shadow-* --font-weight-*')
const REQUIRED_ELEVATION_LEVELS = words('xs sm md lg xl')
const REQUIRED_RADIUS_TOKENS = words(
  '--radius-2xs --radius-xs --radius-sm --radius-md --radius-lg --radius-xl --radius-2xl --radius-composer --radius-composer-home',
)
const REQUIRED_Z_TOKENS = words(
  '--z-base --z-sticky --z-edge --z-rail --z-float --z-header --z-resizer --z-dropdown --z-sheet --z-dialog --z-popover --z-menu --z-alert-dialog --z-tooltip',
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
  /^(?:text|bg|border|border-[trblxyse]|ring|inset-ring|outline|fill|stroke|accent|caret|decoration|divide|from|via|to|shadow)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|olive|mist|taupe)-\d{2,3})(?:\/[\w.[\]%]+)?$/
const ARBITRARY_COLOR_CLASS_RE =
  /^(?:text|bg|border|border-[trblxyse]|ring|inset-ring|outline|fill|stroke|accent|caret|decoration|divide|from|via|to|shadow)-\[(?:#|rgba?\(|hsla?\(|hwb\(|lab\(|lch\(|oklab\(|oklch\()/i
const COLOR_UTILITY_PREFIX_RE =
  /^(?:bg|text|border(?:-[trblxyse])?|ring|inset-ring|outline|fill|stroke|accent|caret|decoration|divide|from|via|to|shadow|placeholder)-(.+)$/
const DISALLOWED_COLOR_MIX_SPACE_RE = /\bcolor-mix\s*\(\s*in\s+srgb(?:-linear)?\b/i
const CSS_VAR_REF_RE = /var\(\s*(--[a-z0-9-]+)\b/g
const CONTRAST_RULE_RE = /^:root(\.dark)?\[data-contrast=['"]([a-z0-9-]+)['"]\]$/
const DISALLOWED_WEIGHT_CLASS_RE =
  /^(?:font-(?:thin|extralight|light|bold|extrabold|black)|font-\[\d+\])$/
const BARE_ROUNDED_CLASS_RE = /^rounded(?:-(?:t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?$/
const ARBITRARY_ROUNDED_CLASS_RE = /^rounded(?:-(?:t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?-\[(.+)\]$/
const BORDER_RADIUS_PROP_RE =
  /^(?:border-radius|border-(?:top|bottom|start|end)-(?:left|right|start|end)-radius)$/

const portable = (filePath) => filePath.split(sep).join('/')
const isStateClass = (cls) => /^(?:is|has)-/.test(cls) || STATE_CLASS_NAMES.has(cls)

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

function validateThemeAndGlobal(parsedCssByRel, { maxThemeTokens, display, fail }) {
  const themeTokens = new Set()
  const themeDeps = new Map()
  const themeEntry = parsedCssByRel.get('styles/theme.css')
  if (!themeEntry) fail('apps/web/src/styles/theme.css', '缺少主题令牌文件')
  else {
    const varsBySel = new Map()
    const contrastVars = new Map()
    for (const node of themeEntry.ast) {
      const sel = node.type === 'rule' ? compact(node.selector) : ''
      const contrastMatch = CONTRAST_RULE_RE.exec(sel)
      if (sel !== ':root' && sel !== ':root.dark' && !contrastMatch) continue
      const decls = node.children.filter((c) => c.type === 'decl' && c.prop.startsWith('--'))
      const names = new Set(decls.map((c) => c.prop))
      if (contrastMatch) {
        const [, darkSuffix, contrastName] = contrastMatch
        const entry = contrastVars.get(contrastName) ?? { light: null, dark: null }
        entry[darkSuffix ? 'dark' : 'light'] = names
        contrastVars.set(contrastName, entry)
      } else {
        varsBySel.set(sel, names)
      }
      for (const decl of decls) {
        for (const m of decl.value.matchAll(CSS_VAR_REF_RE)) addToMapSet(themeDeps, decl.prop, m[1])
      }
    }
    const [light, dark] = [varsBySel.get(':root'), varsBySel.get(':root.dark')]
    if (!light || !dark)
      fail('apps/web/src/styles/theme.css', '必须同时声明 :root 与 :root.dark 主题块')
    else {
      for (const t of light) {
        themeTokens.add(t)
        if (!dark.has(t)) fail('apps/web/src/styles/theme.css', `:root.dark 缺少浅色变量 "${t}"`)
      }
      for (const t of dark)
        if (!light.has(t)) fail('apps/web/src/styles/theme.css', `:root 缺少深色变量 "${t}"`)
      if (light.size > maxThemeTokens) {
        fail(
          'apps/web/src/styles/theme.css',
          `单主题令牌数 ${light.size} 超过上限 ${maxThemeTokens}（请优先复用既有表面与语义令牌，避免平行别名膨胀）`,
        )
      }
      for (const l of REQUIRED_ELEVATION_LEVELS) {
        const t = `--elevation-${l}`
        if (!light.has(t) || !dark.has(t))
          fail('apps/web/src/styles/theme.css', `缺少深浅色对称悬浮阴影变量 "${t}"`)
      }
      for (const [contrastName, pair] of contrastVars) {
        if (!pair.light || !pair.dark) {
          fail(
            'apps/web/src/styles/theme.css',
            `对比度档位 "${contrastName}" 必须同时声明 :root[data-contrast='${contrastName}'] 与 :root.dark[data-contrast='${contrastName}']`,
          )
          continue
        }
        for (const t of pair.light) {
          if (!light.has(t)) {
            fail(
              'apps/web/src/styles/theme.css',
              `对比度档位 "${contrastName}" 禁止声明未在基础 :root 中定义的令牌 "${t}"`,
            )
          } else if (!pair.dark.has(t)) {
            fail(
              'apps/web/src/styles/theme.css',
              `:root.dark[data-contrast='${contrastName}'] 缺少浅色覆写变量 "${t}"`,
            )
          }
        }
        for (const t of pair.dark) {
          if (!light.has(t)) {
            fail(
              'apps/web/src/styles/theme.css',
              `对比度档位 "${contrastName}" 禁止声明未在基础 :root 中定义的令牌 "${t}"`,
            )
          } else if (!pair.light.has(t)) {
            fail(
              'apps/web/src/styles/theme.css',
              `:root[data-contrast='${contrastName}'] 缺少深色覆写变量 "${t}"`,
            )
          }
        }
      }
    }
    walkCss(themeEntry.ast, (node) => {
      if (node.type === 'decl' && /var\(--badge-/.test(node.value)) {
        fail(`${display(themeEntry.file)}:${node.line}`, 'theme.css 禁止自引用 var(--badge-*)')
      }
    })
  }

  const declaredZTokens = new Set()
  const declaredDurationTokens = new Set()
  const inlineBridges = new Map()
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
        else if (parent.prelude === 'inline') {
          themeInline.set(node.prop, node.value)
          for (const m of node.value.matchAll(CSS_VAR_REF_RE)) {
            if (!themeTokens.has(m[1])) continue
            addToMapSet(inlineBridges, node.prop, m[1])
            if (node.prop.startsWith('--color-'))
              addToMapSet(inlineBridges, `color:${node.prop.slice('--color-'.length)}`, m[1])
            else if (node.prop.startsWith('--background-color-'))
              addToMapSet(
                inlineBridges,
                `bg:${node.prop.slice('--background-color-'.length)}`,
                m[1],
              )
            else if (node.prop.startsWith('--shadow-'))
              addToMapSet(inlineBridges, `shadow:${node.prop.slice('--shadow-'.length)}`, m[1])
          }
        }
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
      if (node.prop.startsWith('--duration-')) declaredDurationTokens.add(node.prop)
    })
    const requireAll = (bag, tokens, label) => {
      for (const t of tokens)
        if (!bag.has(t)) fail('apps/web/src/styles/global.css', `${label} "${t}"`)
    }
    for (const resetToken of REQUIRED_THEME_RESETS) {
      if (themeStatic.get(resetToken) !== 'initial') {
        fail(
          'apps/web/src/styles/global.css',
          `@theme 块必须声明 "${resetToken}: initial" 以在编译期清空 Tailwind 默认刻度`,
        )
      }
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

  return { themeTokens, themeDeps, inlineBridges, declaredZTokens, declaredDurationTokens }
}

function indexKeyframesAndClasses(parsedCssByRel, fail) {
  const keyframesByRel = new Map()
  const sharedKeyframes = new Set()
  const bareOwners = new Map()
  const singleOwners = new Map()
  const fallbackOwners = new Map()
  const cssSelectorRefs = []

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
        if (name) addToMapSet(bareOwners, name, entry.module)
      } else if (
        node.type === 'rule' &&
        !ancestors.some((a) => a.type === 'at-rule' && a.name === 'keyframes')
      ) {
        const inConditional = ancestors.some(
          (a) => a.type === 'at-rule' && /^(?:media|supports|starting-style)$/.test(a.name),
        )
        const { referenced, bareDefined, singleSegmentDefined, topLevel } = analyzeSelector(
          node.selector,
          isStateClass,
        )
        if (!inConditional) {
          for (const cls of bareDefined) addToMapSet(bareOwners, cls, entry.module)
          for (const cls of singleSegmentDefined) addToMapSet(singleOwners, cls, entry.module)
        }
        for (const cls of topLevel) addToMapSet(fallbackOwners, cls, entry.module)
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

  return { keyframesByRel, sharedKeyframes, classOwners, cssSelectorRefs }
}

function checkUnusedThemeTokensGraph(themeTokens, themeDeps, usedThemeTokens, fail) {
  const reachable = new Set(usedThemeTokens)
  const queue = [...usedThemeTokens]
  while (queue.length > 0) {
    const deps = themeDeps.get(queue.pop())
    if (!deps) continue
    for (const dep of deps) {
      if (themeTokens.has(dep) && !reachable.has(dep)) {
        reachable.add(dep)
        queue.push(dep)
      }
    }
  }
  for (const token of themeTokens) {
    if (!reachable.has(token)) {
      fail(
        'apps/web/src/styles/theme.css',
        `存在未被业务代码引用的主题令牌 "${token}"（请清理死变量，按需声明）`,
      )
    }
  }
}

/** Check frontend design tokens, @theme namespace resets, zero-@apply discipline, dead theme tokens, oklab mixing, base-layer isolation, @keyframes ownership, module-private CSS encapsulation, @layer discipline and file size cap. */
export function checkWebStyles(
  root,
  {
    maxCssFileLines = MAX_CSS_FILE_LINES,
    maxThemeTokens = MAX_THEME_TOKENS,
    checkUnusedThemeTokens = true,
  } = {},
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
    const source = readFileSync(file, 'utf8')
    const lineCount =
      (source.match(/\n/g)?.length ?? 0) + (source.length > 0 && !source.endsWith('\n') ? 1 : 0)
    if (!rel.startsWith('assets/fonts/') && lineCount > maxCssFileLines) {
      fail(
        display(file),
        `单个样式表行数 ${lineCount} 超过上限 ${maxCssFileLines} 行（请按职责拆分为独立子域样式表）`,
      )
    }
    parsedCssByRel.set(rel, {
      file,
      rel,
      module: moduleOf(sourceDirectory, file),
      ast: parseCssBlock(stripCssComments(source)).children,
    })
  }

  const { themeTokens, themeDeps, inlineBridges, declaredZTokens, declaredDurationTokens } =
    validateThemeAndGlobal(parsedCssByRel, { maxThemeTokens, display, fail })
  const { keyframesByRel, sharedKeyframes, classOwners, cssSelectorRefs } =
    indexKeyframesAndClasses(parsedCssByRel, fail)

  const usedThemeTokens = new Set()
  const markThemeRef = (key) => {
    if (themeTokens.has(key)) usedThemeTokens.add(key)
    const bridged = inlineBridges.get(key)
    if (bridged) for (const t of bridged) usedThemeTokens.add(t)
  }

  // --- Shared utility token validator (Rules 2-7 in @apply & TSX) ---
  const checkUtilityToken = (rawToken, loc) => {
    const token = stripTailwindVariants(rawToken)
    if (!token) return
    const baseToken = token.split('/')[0]
    const colorMatch = COLOR_UTILITY_PREFIX_RE.exec(baseToken)
    if (colorMatch) markThemeRef(`color:${colorMatch[1]}`)
    if (baseToken.startsWith('bg-')) markThemeRef(`bg:${baseToken.slice('bg-'.length)}`)
    if (baseToken.startsWith('shadow-')) markThemeRef(`shadow:${baseToken.slice('shadow-'.length)}`)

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
    } else {
      const durVar = /^duration-(?:\(|\[var\()(--duration-[a-z0-9-]+)(?:\)|\)\])$/.exec(token)?.[1]
      if (durVar && !declaredDurationTokens.has(durVar))
        fail(loc, `引用了未在 global.css 中声明的动效时长令牌 "${durVar}"`)
    }
  }

  // --- Per-CSS-file validation (Rules 1-8a & 10) ---
  for (const entry of parsedCssByRel.values()) {
    const isTheme = entry.rel === 'styles/theme.css'
    const isGlobal = entry.rel === 'styles/global.css'
    const isSidebar = entry.rel === 'features/chat/styles/sidebar.css'
    const localKf = keyframesByRel.get(entry.rel) ?? new Set()

    if (!UNLAYERED_EXEMPT_FILES.has(entry.rel) && !entry.rel.startsWith('assets/fonts/')) {
      for (const node of entry.ast) {
        if (node.type === 'rule') {
          fail(
            `${display(entry.file)}:${node.line}`,
            `禁止在 @layer 外声明顶层选择器规则 "${compact(node.selector)}"（请收入 @layer components 或改用组件变体，避免破层覆写）`,
          )
        }
      }
    }

    walkCss(entry.ast, (node, ancestors) => {
      const loc = `${display(entry.file)}:${node.line}`
      if (node.type === 'rule') {
        if (!isTheme && !isGlobal && /:root\.dark\b/.test(node.selector)) {
          fail(loc, ':root.dark 仅允许出现在 styles/theme.css 与 styles/global.css')
        }
        return
      }
      if (node.type === 'at-rule' && node.name === 'apply') {
        fail(
          loc,
          `禁止在样式表中使用 @apply（常规布局与变体请写在 TSX Tailwind，复杂原生样式请写纯 CSS）`,
        )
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

      if (!isTheme && !inThemeInline) {
        for (const m of node.value.matchAll(CSS_VAR_REF_RE)) markThemeRef(m[1])
      }
      if (DISALLOWED_COLOR_MIX_SPACE_RE.test(node.value)) {
        fail(
          loc,
          `禁止使用 color-mix(in srgb, ...)（请统一使用 color-mix(in oklab, ...) 保持混色空间一致）`,
        )
      }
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

  // --- Base-layer isolation & strict module-private CSS encapsulation (Rules 8b & 9) ---
  const checkClassReference = (className, fromModule, loc) => {
    if (isStateClass(className)) return
    const owners = classOwners.get(className)
    if (!owners || owners.size === 0 || owners.has(fromModule)) return
    if (fromModule !== 'styles' && owners.has('styles')) return

    const edgeKey = `${fromModule} -> ${[...owners].sort().join('|')} (.${className})`
    if (BASE_MODULES.has(fromModule)) fail(loc, `禁止基础层反向依赖上层样式类名 ${edgeKey}`)
    else
      fail(loc, `禁止跨模块引用私有样式类名 ${edgeKey}（仅允许引用 styles 基础原语或同模块私有类）`)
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
    const { tokens, cssTokenLiterals, nativeDialogLines, parseError } = extractTsxStyleInfo(
      file,
      sourceText,
    )
    if (parseError) {
      fail(
        `${display(file)}:${lineNumberAt(sourceText, parseError.labels?.[0]?.start ?? 0)}`,
        `无法解析源码 (${parseError.message})`,
      )
      continue
    }
    for (const tokenName of cssTokenLiterals) markThemeRef(tokenName)
    for (const line of nativeDialogLines) {
      fail(
        `${display(file)}:${line}`,
        '禁止直接使用原生 <dialog>（请统一使用 components/ui 的 Dialog / AlertDialog / Sheet，保持单一 Portal 浮层栈）',
      )
    }
    for (const { token, line } of tokens) {
      const loc = `${display(file)}:${line}`
      checkUtilityToken(token, loc)
      checkClassReference(token, mod, loc)
    }
  }

  if (checkUnusedThemeTokens && themeTokens.size > 0) {
    checkUnusedThemeTokensGraph(themeTokens, themeDeps, usedThemeTokens, fail)
  }

  return violations
}

if (import.meta.main) {
  const violations = checkWebStyles(fileURLToPath(new URL('../../', import.meta.url)))
  if (violations.length) {
    console.error(violations.join('\n'))
    process.exitCode = 1
  } else console.log('前端样式与设计令牌检查通过')
}
