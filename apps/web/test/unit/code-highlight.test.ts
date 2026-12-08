import fc from 'fast-check'
import { expect, test } from 'vitest'
import { formatCodeLanguage, highlightCode } from '@/features/chat/code-highlight'

test('code highlighter preserves exact text across languages, Unicode and unknown fences', () => {
  const samples: ReadonlyArray<readonly [string, string]> = [
    [
      'ts',
      "const message: string = '你好，龘'\n// comment\nexport function run(n = 42) {\n  return message\n}\n",
    ],
    ['json', '{\n  "name": "ashore",\n  "count": 3,\n  "enabled": true\n}\n'],
    [
      'css',
      '/* card */\n@media (max-width: 600px) {\n  .box { color: #17665b; --gap: 12px; }\n}\n',
    ],
    ['html', '<!-- tip --><button data-id="1">OK</button>\n'],
    ['bash', '# build\nexport MODE="prod"\nnpm run --silent build $MODE\n'],
    ['python', '@cache\ndef greet(name: str) -> str:\n    # hi\n    return f"hi {name}"\n'],
    ['sql', "SELECT id, count FROM runs WHERE status = 'ok' LIMIT 10 -- latest\n"],
    ['yaml', '# config\nmodel: gpt-5\nretries: 2\nenabled: true\n'],
    ['toml', '[server]\n# listen\nhost = "127.0.0.1"\nport = 8080\nenabled = true\n'],
    [
      'dockerfile',
      '# base\nFROM node:22-alpine AS build\nWORKDIR /app\nCOPY --from=build $HOME .\n',
    ],
    ['kotlin', 'data class User(val name: String)\nfun greet(u: User) = println(u.name)\n'],
    ['diff', '--- a.ts\n+++ b.ts\n@@ -1,2 +1,2 @@\n-old()\n+new()\n keep()\n'],
    ['unknown-lang', 'plain text 123\n'],
    ['', ''],
  ]

  for (const [lang, source] of samples) {
    const tokens = highlightCode(source, lang)
    expect(tokens.map((token) => token.text).join(''), lang || 'empty').toBe(source)
  }
})

test('code highlighter classifies semantic token kinds and formats language labels', () => {
  const tsTokens = highlightCode("const value: User = load('你好', 12) // note", 'ts')
  expect(tsTokens.some((t) => t.kind === 'keyword' && t.text === 'const')).toBe(true)
  expect(tsTokens.some((t) => t.kind === 'type' && t.text === 'User')).toBe(true)
  expect(tsTokens.some((t) => t.kind === 'function' && t.text === 'load')).toBe(true)
  expect(tsTokens.some((t) => t.kind === 'string' && t.text === "'你好'")).toBe(true)
  expect(tsTokens.some((t) => t.kind === 'number' && t.text === '12')).toBe(true)
  expect(tsTokens.some((t) => t.kind === 'comment' && t.text === '// note')).toBe(true)

  const jsonTokens = highlightCode('{"key": "val", "ok": false}', 'json')
  expect(jsonTokens.some((t) => t.kind === 'property' && t.text === '"key"')).toBe(true)
  expect(jsonTokens.some((t) => t.kind === 'string' && t.text === '"val"')).toBe(true)
  expect(jsonTokens.some((t) => t.kind === 'keyword' && t.text === 'false')).toBe(true)

  const diffTokens = highlightCode('@@ -1 +1 @@\n-old\n+new\n', 'diff')
  expect(diffTokens.some((t) => t.kind === 'keyword' && t.text.startsWith('@@'))).toBe(true)
  expect(diffTokens.some((t) => t.kind === 'removed' && t.text === '-old\n')).toBe(true)
  expect(diffTokens.some((t) => t.kind === 'added' && t.text === '+new\n')).toBe(true)

  const tomlTokens = highlightCode('[server]\nport = 8080 # port', 'toml')
  expect(tomlTokens.some((t) => t.kind === 'type' && t.text === '[server]')).toBe(true)
  expect(tomlTokens.some((t) => t.kind === 'property' && t.text === 'port')).toBe(true)
  expect(tomlTokens.some((t) => t.kind === 'number' && t.text === '8080')).toBe(true)

  const dockerTokens = highlightCode(
    'FROM node:22 AS base\nRUN --mount=type=cache echo $HOME',
    'dockerfile',
  )
  expect(dockerTokens.some((t) => t.kind === 'keyword' && t.text === 'FROM')).toBe(true)
  expect(dockerTokens.some((t) => t.kind === 'property' && t.text === '$HOME')).toBe(true)

  expect(formatCodeLanguage('tsx')).toBe('TSX')
  expect(formatCodeLanguage('py')).toBe('Python')
  expect(formatCodeLanguage('toml')).toBe('TOML')
  expect(formatCodeLanguage('dockerfile')).toBe('Dockerfile')
  expect(formatCodeLanguage('kt')).toBe('Kotlin')
  expect(formatCodeLanguage('')).toBe('代码')
  expect(formatCodeLanguage('zig')).toBe('zig')
})

test('code highlighter round-trips arbitrary strings across all supported languages', () => {
  const langArb = fc.constantFrom(
    'ts',
    'tsx',
    'json',
    'css',
    'html',
    'bash',
    'python',
    'sql',
    'yaml',
    'toml',
    'dockerfile',
    'kotlin',
    'vue',
    'diff',
    'unknown',
    '',
  )
  fc.assert(
    fc.property(langArb, fc.string({ maxLength: 200 }), (lang, source) => {
      const joined = highlightCode(source, lang)
        .map((token) => token.text)
        .join('')
      expect(joined).toBe(source)
    }),
    { numRuns: 150 },
  )
})
