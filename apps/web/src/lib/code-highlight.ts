/**
 * 轻量零依赖代码块词法高亮器：
 * - 单遍正则扫描常见语言，纯 React 节点渲染（无 innerHTML 风险）；
 * - 核心不变量：返回的所有 token.text 拼接后与原始 code 逐字一致，确保文本选择与复制无损。
 */
export type TokenKind =
  | 'plain'
  | 'comment'
  | 'keyword'
  | 'string'
  | 'number'
  | 'type'
  | 'function'
  | 'property'
  | 'tag'
  | 'added'
  | 'removed'

export type CodeToken = {
  kind: TokenKind
  text: string
}

type TokenRule = {
  kind: Exclude<TokenKind, 'plain'>
  pattern: string
}

type Grammar = {
  rules: readonly TokenRule[]
  flags?: string
}

const languageNames: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TSX',
  typescript: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JSX',
  javascript: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  json: 'JSON',
  jsonc: 'JSONC',
  html: 'HTML',
  xml: 'XML',
  svg: 'SVG',
  css: 'CSS',
  scss: 'SCSS',
  bash: 'Bash',
  sh: 'Shell',
  shell: 'Shell',
  zsh: 'Zsh',
  powershell: 'PowerShell',
  ps1: 'PowerShell',
  pwsh: 'PowerShell',
  py: 'Python',
  python: 'Python',
  go: 'Go',
  rs: 'Rust',
  rust: 'Rust',
  java: 'Java',
  c: 'C',
  cpp: 'C++',
  cs: 'C#',
  csharp: 'C#',
  sql: 'SQL',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  ini: 'INI',
  env: 'Env',
  dotenv: 'Env',
  dockerfile: 'Dockerfile',
  docker: 'Dockerfile',
  graphql: 'GraphQL',
  gql: 'GraphQL',
  swift: 'Swift',
  kt: 'Kotlin',
  kotlin: 'Kotlin',
  vue: 'Vue',
  svelte: 'Svelte',
  prisma: 'Prisma',
  http: 'HTTP',
  diff: 'Diff',
  patch: 'Diff',
  md: 'Markdown',
  markdown: 'Markdown',
  mermaid: 'Mermaid',
  plaintext: '纯文本',
  text: '纯文本',
  txt: '纯文本',
}

const jsGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`\/\/[^\n]*|\/\*[\s\S]*?\*\/` },
    {
      kind: 'string',
      pattern: String.raw`\`(?:\\[\s\S]|[^\\\`])*\`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`,
    },
    {
      kind: 'keyword',
      pattern: String.raw`\b(?:as|async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|from|function|get|if|implements|import|in|instanceof|interface|let|new|null|of|private|protected|public|readonly|return|satisfies|set|static|super|switch|this|throw|true|try|type|typeof|undefined|var|void|while|with|yield)\b`,
    },
    {
      kind: 'number',
      pattern: String.raw`\b(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?n?)\b`,
    },
    { kind: 'type', pattern: String.raw`\b[A-Z][A-Za-z0-9_]*\b` },
    { kind: 'function', pattern: String.raw`\b[a-z_$][\w$]*(?=\s*\()` },
  ],
}

const jsonGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`\/\/[^\n]*|\/\*[\s\S]*?\*\/` },
    { kind: 'property', pattern: String.raw`"(?:\\.|[^"\\\n])*"(?=\s*:)` },
    { kind: 'string', pattern: String.raw`"(?:\\.|[^"\\\n])*"` },
    { kind: 'keyword', pattern: String.raw`\b(?:true|false|null)\b` },
    { kind: 'number', pattern: String.raw`-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b` },
  ],
}

const cssGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`\/\*[\s\S]*?\*\/` },
    { kind: 'string', pattern: String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'` },
    { kind: 'keyword', pattern: String.raw`@[a-zA-Z-]+` },
    { kind: 'property', pattern: String.raw`--[a-zA-Z0-9_-]+|(?<=^|[\s{;])[a-zA-Z-]+(?=\s*:)` },
    {
      kind: 'number',
      pattern: String.raw`#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|dvh|dvw|%|ms|s|fr|deg|lh|ch)?\b`,
    },
  ],
}

const markupGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`<!--[\s\S]*?-->` },
    { kind: 'string', pattern: String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'` },
    { kind: 'tag', pattern: String.raw`(?<=<\/?)[A-Za-z][\w:-]*` },
    { kind: 'property', pattern: String.raw`\b[a-zA-Z_:][\w:.-]*(?=\s*=)` },
  ],
}

const shellGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`#[^\n]*` },
    { kind: 'string', pattern: String.raw`"(?:\\.|[^"\\\n])*"|'[^'\n]*'` },
    { kind: 'property', pattern: String.raw`\$[A-Za-z_][\w]*|\$\{[^}\n]+\}` },
    { kind: 'type', pattern: String.raw`(?<=^|\s)--?[a-zA-Z0-9][\w-]*` },
    {
      kind: 'keyword',
      pattern: String.raw`\b(?:if|then|else|elif|fi|for|in|do|done|while|until|case|esac|function|return|local|export|unset|readonly|set|shift|exit|true|false|param|foreach|try|catch|finally|throw)\b`,
    },
    { kind: 'number', pattern: String.raw`\b\d+(?:\.\d+)?\b` },
  ],
  flags: 'gm',
}

const pythonGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`#[^\n]*` },
    {
      kind: 'string',
      pattern: String.raw`"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`,
    },
    { kind: 'type', pattern: String.raw`@[A-Za-z_][\w.]*` },
    {
      kind: 'keyword',
      pattern: String.raw`\b(?:False|None|True|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|match|nonlocal|not|or|pass|raise|return|try|while|with|yield)\b`,
    },
    {
      kind: 'number',
      pattern: String.raw`\b(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?)\b`,
    },
    { kind: 'type', pattern: String.raw`\b[A-Z][A-Za-z0-9_]*\b` },
    { kind: 'function', pattern: String.raw`\b[a-z_][\w]*(?=\s*\()` },
  ],
}

const cLikeGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`\/\/[^\n]*|\/\*[\s\S]*?\*\/` },
    {
      kind: 'string',
      pattern: String.raw`\`[^\`]*\`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`,
    },
    {
      kind: 'keyword',
      pattern: String.raw`\b(?:actor|async|await|bool|break|case|catch|char|class|const|continue|crate|default|defer|do|double|else|enum|extension|extern|false|final|finally|float|fn|for|fun|func|go|goto|guard|if|impl|import|in|int|interface|let|long|loop|map|match|mod|mut|namespace|new|nil|null|override|package|private|protected|protocol|pub|public|range|ref|return|sealed|select|self|short|signed|sizeof|static|struct|super|suspend|switch|template|this|throw|trait|true|try|type|typedef|typename|uint|unsafe|unsigned|use|using|val|var|virtual|void|where|while)\b`,
    },
    {
      kind: 'number',
      pattern: String.raw`\b(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?)\b`,
    },
    { kind: 'type', pattern: String.raw`\b[A-Z][A-Za-z0-9_]*\b` },
    { kind: 'function', pattern: String.raw`\b[a-z_][\w]*(?=\s*\()` },
  ],
}

const sqlGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`--[^\n]*|\/\*[\s\S]*?\*\/` },
    { kind: 'string', pattern: String.raw`'(?:''|[^'\n])*'` },
    {
      kind: 'keyword',
      pattern: String.raw`\b(?:SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|AS|AND|OR|NOT|IN|IS|NULL|ORDER|BY|GROUP|HAVING|LIMIT|OFFSET|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|ALTER|DROP|TABLE|INDEX|VIEW|PRIMARY|KEY|FOREIGN|REFERENCES|UNIQUE|DEFAULT|BEGIN|COMMIT|ROLLBACK|UNION|ALL|DISTINCT|CASE|WHEN|THEN|ELSE|END|COUNT|SUM|AVG|MIN|MAX|EXISTS|BETWEEN|LIKE|DESC|ASC)\b`,
    },
    { kind: 'number', pattern: String.raw`\b\d+(?:\.\d+)?\b` },
  ],
  flags: 'gi',
}

const yamlGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`#[^\n]*` },
    { kind: 'string', pattern: String.raw`"(?:\\.|[^"\\\n])*"|'[^'\n]*'` },
    { kind: 'property', pattern: String.raw`(?<=^|[ \t-])[A-Za-z0-9_.-]+(?=\s*:)` },
    { kind: 'keyword', pattern: String.raw`\b(?:true|false|null|yes|no)\b` },
    { kind: 'number', pattern: String.raw`-?\b\d+(?:\.\d+)?\b` },
  ],
  flags: 'gm',
}

const configGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`[#;][^\n]*` },
    { kind: 'string', pattern: String.raw`"(?:\\.|[^"\\\n])*"|'[^'\n]*'` },
    { kind: 'type', pattern: String.raw`^\s*\[[^\n\]]+\]` },
    { kind: 'property', pattern: String.raw`(?<=^|[ \t])[A-Za-z0-9_.-]+(?=\s*=)` },
    { kind: 'keyword', pattern: String.raw`\b(?:true|false|null)\b` },
    { kind: 'number', pattern: String.raw`-?\b\d+(?:\.\d+)?\b` },
  ],
  flags: 'gm',
}

const dockerfileGrammar: Grammar = {
  rules: [
    { kind: 'comment', pattern: String.raw`#[^\n]*` },
    { kind: 'string', pattern: String.raw`"(?:\\.|[^"\\\n])*"|'[^'\n]*'` },
    {
      kind: 'keyword',
      pattern: String.raw`^\s*(?:FROM|RUN|CMD|LABEL|EXPOSE|ENV|ADD|COPY|ENTRYPOINT|VOLUME|USER|WORKDIR|ARG|ONBUILD|STOPSIGNAL|HEALTHCHECK|SHELL)\b|\bAS\b`,
    },
    { kind: 'property', pattern: String.raw`\$[A-Za-z_][\w]*|\$\{[^}\n]+\}` },
    { kind: 'type', pattern: String.raw`(?<=^|\s)--[a-zA-Z0-9][\w-]*` },
  ],
  flags: 'gm',
}

const grammarMap: Record<string, Grammar> = {
  ts: jsGrammar,
  tsx: jsGrammar,
  typescript: jsGrammar,
  js: jsGrammar,
  jsx: jsGrammar,
  javascript: jsGrammar,
  mjs: jsGrammar,
  cjs: jsGrammar,
  json: jsonGrammar,
  jsonc: jsonGrammar,
  css: cssGrammar,
  scss: cssGrammar,
  html: markupGrammar,
  xml: markupGrammar,
  svg: markupGrammar,
  vue: markupGrammar,
  svelte: markupGrammar,
  bash: shellGrammar,
  sh: shellGrammar,
  shell: shellGrammar,
  zsh: shellGrammar,
  powershell: shellGrammar,
  ps1: shellGrammar,
  pwsh: shellGrammar,
  py: pythonGrammar,
  python: pythonGrammar,
  go: cLikeGrammar,
  rs: cLikeGrammar,
  rust: cLikeGrammar,
  java: cLikeGrammar,
  c: cLikeGrammar,
  cpp: cLikeGrammar,
  cs: cLikeGrammar,
  csharp: cLikeGrammar,
  swift: cLikeGrammar,
  kt: cLikeGrammar,
  kotlin: cLikeGrammar,
  graphql: cLikeGrammar,
  gql: cLikeGrammar,
  prisma: cLikeGrammar,
  sql: sqlGrammar,
  yaml: yamlGrammar,
  yml: yamlGrammar,
  toml: configGrammar,
  ini: configGrammar,
  env: configGrammar,
  dotenv: configGrammar,
  dockerfile: dockerfileGrammar,
  docker: dockerfileGrammar,
}

const compiledCache = new Map<
  Grammar,
  { regex: RegExp; kinds: readonly Exclude<TokenKind, 'plain'>[] }
>()

// 将同一语言的各条规则合并为单条按优先级从左到右匹配的正则并缓存，避免重复编译
function compileGrammar(grammar: Grammar) {
  let entry = compiledCache.get(grammar)
  if (!entry) {
    const source = grammar.rules.map((rule) => `(${rule.pattern})`).join('|')
    entry = {
      regex: new RegExp(source, grammar.flags ?? 'g'),
      kinds: grammar.rules.map((rule) => rule.kind),
    }
    compiledCache.set(grammar, entry)
  }
  return entry
}

// 合并相邻的同类型 token，减少流式输出时渲染的 DOM 节点数量
function pushToken(tokens: CodeToken[], kind: TokenKind, text: string): void {
  if (!text) return
  const last = tokens.at(-1)
  if (last && last.kind === kind) last.text += text
  else tokens.push({ kind, text })
}

export type DiffLineKind = 'added' | 'removed' | 'hunk' | 'meta' | 'context'

export function classifyDiffLine(line: string): { diff: DiffLineKind; tokenKind: TokenKind } {
  if (line.startsWith('@@')) return { diff: 'hunk', tokenKind: 'keyword' }
  if (line.startsWith('+++') || line.startsWith('---')) {
    return { diff: 'meta', tokenKind: 'comment' }
  }
  if (line.startsWith('+')) return { diff: 'added', tokenKind: 'added' }
  if (line.startsWith('-')) return { diff: 'removed', tokenKind: 'removed' }
  return { diff: 'context', tokenKind: 'plain' }
}

function highlightDiff(code: string): CodeToken[] {
  const tokens: CodeToken[] = []
  let index = 0
  while (index < code.length) {
    const end = code.indexOf('\n', index)
    const sliceEnd = end === -1 ? code.length : end + 1
    const line = code.slice(index, sliceEnd)
    pushToken(tokens, classifyDiffLine(line).tokenKind, line)
    index = sliceEnd
  }
  return tokens
}

export function formatCodeLanguage(language: string): string {
  const normalized = language.trim().toLocaleLowerCase()
  if (!normalized) return '代码'
  return Object.hasOwn(languageNames, normalized) ? languageNames[normalized]! : language
}

export function highlightCode(code: string, language?: string): CodeToken[] {
  if (!code) return []
  const normalized = language?.trim().toLocaleLowerCase() ?? ''
  if (normalized === 'diff' || normalized === 'patch') return highlightDiff(code)
  const grammar = Object.hasOwn(grammarMap, normalized) ? grammarMap[normalized] : undefined
  if (!grammar) return [{ kind: 'plain', text: code }]

  const { regex, kinds } = compileGrammar(grammar)
  regex.lastIndex = 0
  const tokens: CodeToken[] = []
  let cursor = 0
  for (const match of code.matchAll(regex)) {
    const start = match.index
    if (start > cursor) pushToken(tokens, 'plain', code.slice(cursor, start))
    let kind: TokenKind = 'plain'
    for (let group = 0; group < kinds.length; group++) {
      if (match[group + 1] !== undefined) {
        kind = kinds[group]!
        break
      }
    }
    pushToken(tokens, kind, match[0])
    cursor = start + match[0].length
  }
  if (cursor < code.length) pushToken(tokens, 'plain', code.slice(cursor))
  return tokens
}
