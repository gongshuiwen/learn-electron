import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { build } from 'esbuild'

const bundled = await build({
  entryPoints: [
    fileURLToPath(new URL('../../src/features/chat/code-highlight.ts', import.meta.url)),
  ],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const { formatCodeLanguage, highlightCode } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`
)

test('code highlighter preserves exact text across languages, Unicode and unknown fences', () => {
  const samples = [
    [
      'ts',
      "const message: string = '你好，龘'\n// comment\nexport function run(n = 42) {\n  return message\n}\n",
    ],
    ['json', '{\n  "name": "athena",\n  "count": 3,\n  "enabled": true\n}\n'],
    [
      'css',
      '/* card */\n@media (max-width: 600px) {\n  .box { color: #17665b; --gap: 12px; }\n}\n',
    ],
    ['html', '<!-- tip --><button data-id="1">OK</button>\n'],
    ['bash', '# build\nexport MODE="prod"\nnpm run --silent build $MODE\n'],
    ['python', '@cache\ndef greet(name: str) -> str:\n    # hi\n    return f"hi {name}"\n'],
    ['sql', "SELECT id, count FROM runs WHERE status = 'ok' LIMIT 10 -- latest\n"],
    ['yaml', '# config\nmodel: gpt-5\nretries: 2\nenabled: true\n'],
    ['diff', '--- a.ts\n+++ b.ts\n@@ -1,2 +1,2 @@\n-old()\n+new()\n keep()\n'],
    ['unknown-lang', 'plain text 123\n'],
    ['', ''],
  ]

  for (const [lang, source] of samples) {
    const tokens = highlightCode(source, lang)
    assert.equal(
      tokens.map((token) => token.text).join(''),
      source,
      `round-trip mismatch for ${lang || 'empty'}`,
    )
  }
})

test('code highlighter classifies semantic token kinds and formats language labels', () => {
  const tsTokens = highlightCode("const value: User = load('你好', 12) // note", 'ts')
  assert.ok(tsTokens.some((t) => t.kind === 'keyword' && t.text === 'const'))
  assert.ok(tsTokens.some((t) => t.kind === 'type' && t.text === 'User'))
  assert.ok(tsTokens.some((t) => t.kind === 'function' && t.text === 'load'))
  assert.ok(tsTokens.some((t) => t.kind === 'string' && t.text === "'你好'"))
  assert.ok(tsTokens.some((t) => t.kind === 'number' && t.text === '12'))
  assert.ok(tsTokens.some((t) => t.kind === 'comment' && t.text === '// note'))

  const jsonTokens = highlightCode('{"key": "val", "ok": false}', 'json')
  assert.ok(jsonTokens.some((t) => t.kind === 'property' && t.text === '"key"'))
  assert.ok(jsonTokens.some((t) => t.kind === 'string' && t.text === '"val"'))
  assert.ok(jsonTokens.some((t) => t.kind === 'keyword' && t.text === 'false'))

  const diffTokens = highlightCode('@@ -1 +1 @@\n-old\n+new\n', 'diff')
  assert.ok(diffTokens.some((t) => t.kind === 'keyword' && t.text.startsWith('@@')))
  assert.ok(diffTokens.some((t) => t.kind === 'removed' && t.text === '-old\n'))
  assert.ok(diffTokens.some((t) => t.kind === 'added' && t.text === '+new\n'))

  assert.equal(formatCodeLanguage('tsx'), 'TSX')
  assert.equal(formatCodeLanguage('py'), 'Python')
  assert.equal(formatCodeLanguage(''), '代码')
  assert.equal(formatCodeLanguage('toml'), 'toml')
})
