import assert from 'node:assert/strict'
import test from 'node:test'
import { parseSchema } from '../../../src/contracts/index.ts'

test('parseSchema validates generated HTTP contract schemas and rejects invalid shapes', () => {
  const models = [{ id: 'model', name: 'Model' }]
  assert.deepEqual(parseSchema('ChatGPTModels', models, '模型目录格式无效'), models)
  assert.throws(() => parseSchema('ChatGPTModels', [{ id: 'model' }], '模型目录格式无效'))
})
