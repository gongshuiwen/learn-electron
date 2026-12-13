import assert from 'node:assert/strict'
import test from 'node:test'
import {
  boundPatchText,
  createUnifiedPatch,
  DEFAULT_MAX_PATCH_BYTES,
  formatBoundedPatch,
  sliceUtf8Bytes,
} from '../src/diff/index.ts'

test('createUnifiedPatch handles create, edit, delete, CRLF, empty files, and trailing newline changes', () => {
  // Empty create / delete emit header-only patches
  assert.equal(createUnifiedPatch('empty.txt', '', '', 'create'), '--- /dev/null\n+++ empty.txt\n')
  assert.equal(createUnifiedPatch('empty.txt', '', '', 'delete'), '--- empty.txt\n+++ /dev/null\n')

  // Create with CRLF and no trailing newline preserves exact content + marker
  const created = createUnifiedPatch('a.txt', '', 'line1\r\nline2', 'create')
  assert.equal(
    created,
    '--- /dev/null\n+++ a.txt\n@@ -0,0 +1,2 @@\n+line1\r\n+line2\n\\ No newline at end of file\n',
  )

  // Delete with trailing newline omits marker
  const deleted = createUnifiedPatch('a.txt', 'hello\n', '', 'delete')
  assert.equal(deleted, '--- a.txt\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-hello\n')

  // Edit with gitPrefixes option and trailing-newline-only diff
  const nlEdit = createUnifiedPatch('src/a.ts', 'const x = 1', 'const x = 1\n', {
    mode: 'edit',
    gitPrefixes: true,
  })
  assert.match(nlEdit, /^--- a\/src\/a\.ts\n\+\+\+ b\/src\/a\.ts\n@@ -1,1 \+1,1 @@/m)
  assert.match(nlEdit, /-const x = 1\n\\ No newline at end of file\n\+const x = 1\n/)

  // No-op edit returns empty string
  assert.equal(createUnifiedPatch('same.txt', 'abc\n', 'abc\n', 'edit'), '')
})

test('createUnifiedPatch degrades cleanly on large files beyond LCS budget and bounds UTF-8 output', () => {
  // 700 x 700 > 400,000 LCS cell budget triggers linear fallback without crashing or hanging
  const before = Array.from({ length: 700 }, (_, i) => `old-line-content-${i}`).join('\n') + '\n'
  const after = Array.from({ length: 700 }, (_, i) => `new-line-content-${i}`).join('\n') + '\n'
  const bounded = formatBoundedPatch('big.txt', before, after, 'edit', DEFAULT_MAX_PATCH_BYTES)
  assert.equal(bounded.truncated, true)
  assert.ok(Buffer.byteLength(bounded.diff, 'utf8') <= DEFAULT_MAX_PATCH_BYTES)
  assert.match(bounded.diff, /补丁预览已截断/)

  // Multi-byte UTF-8 boundary slicing never produces replacement characters
  const sliced = sliceUtf8Bytes('中文测试内容', 7)
  assert.ok(Buffer.byteLength(sliced, 'utf8') <= 7)
  assert.equal(sliced.includes('\uFFFD'), false)

  // boundPatchText leaves small patches untouched
  const small = boundPatchText('--- a\n+++ b\n', 1024)
  assert.deepEqual(small, { diff: '--- a\n+++ b\n', truncated: false })
})
