import assert from 'node:assert/strict'
import test from 'node:test'
import { parseSchema } from '../../../src/contracts/index.ts'

test('cached ChatGPT models require the public catalog structure', () => {
  const models = [{ id: 'model', name: 'Model' }]
  assert.deepEqual(parseSchema('ChatGPTModels', models, '模型目录格式无效'), models)
  assert.throws(() => parseSchema('ChatGPTModels', [{ id: 'model' }], '模型目录格式无效'))
})
