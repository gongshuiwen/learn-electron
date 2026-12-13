import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'orval'
import { loadOpenApi } from './scripts/codegen/openapi.mjs'

const at = (path) => fileURLToPath(new URL(path, import.meta.url))

function responseSchemas(value) {
  if (Array.isArray(value)) {
    for (const entry of value) responseSchemas(entry)
    return
  }
  if (!value || typeof value !== 'object') return
  delete value.default
  if (
    typeof value['x-utf16-maxLength'] === 'number' ||
    typeof value['x-trimmed-utf16-maxLength'] === 'number'
  )
    value.format = 'utf16-length'
  for (const key of ['properties', 'patternProperties', '$defs'])
    for (const entry of Object.values(value[key] ?? {})) responseSchemas(entry)
  for (const key of ['items', 'additionalProperties', 'allOf', 'anyOf', 'oneOf', 'not'])
    responseSchemas(value[key])
}

export default defineConfig(async () => {
  const document = await loadOpenApi()
  for (const schema of Object.values(document.components.schemas)) responseSchemas(schema)
  for (const path of Object.values(document.paths)) {
    for (const operation of Object.values(path)) {
      if (!operation?.responses) continue
      for (const [status, response] of Object.entries(operation.responses)) {
        if (response.$ref?.startsWith('#/components/responses/'))
          operation.responses[status] =
            document.components.responses[response.$ref.split('/').at(-1)]
      }
    }
  }
  delete document.components.responses
  const snapshot = document.components.schemas.ConversationSnapshot
  snapshot.type = 'object'
  snapshot.format = 'conversation-snapshot'
  const event = document.components.schemas.RunEvent
  event.type = 'object'
  event.format = 'run-event'
  document.components.schemas.ModelDefinitions.format = 'unique-models'
  document.components.schemas.ModelDefinition.type = 'object'
  document.components.schemas.ModelDefinition.format = 'model-limits'
  for (const key of ['CredentialHeaders', 'McpEnvVars', 'AcpEnvVars', 'AcpConfigValues']) {
    const { propertyNames, maxProperties, description, ...recordValues } =
      document.components.schemas[key]
    // Check the original names because Zod records omit __proto__ from the parsed output.
    document.components.schemas[key] = {
      allOf: [{ format: 'credential-header-names', propertyNames, maxProperties }, recordValues],
      description,
    }
  }
  return {
    web: {
      input: {
        target: document,
        filters: {
          mode: 'exclude',
          operationIds: ['streamRunEvents', 'streamConversationEvents'],
          includeUnreferencedSchemas: true,
        },
      },
      output: {
        target: at('./apps/web/src/api/generated/client.ts'),
        schemas: {
          path: at('./apps/web/src/api/generated/schemas.ts'),
          type: 'zod',
          mode: 'single',
        },
        client: 'react-query',
        httpClient: 'fetch',
        tsconfig: at('./apps/web/tsconfig.json'),
        packageJson: at('./apps/web/package.json'),
        baseUrl: '',
        urlEncodeParameters: true,
        override: {
          header: () => [
            'Generated from api/openapi.yaml by Orval. DO NOT EDIT.',
            'Run pnpm run generate:client.',
          ],
          mutator: { path: '@/api/http', name: 'httpFetch' },
          includeZodSchemaInArguments: true,
          query: { version: 5 },
          zod: {
            version: 4,
            exactOptional: true,
            generateReusableSchemas: true,
            schemaExtension: [
              {
                type: 'unknown',
                format: 'credential-header-names',
                validatorsGenerator: ({ propertyNames, maxProperties }) => {
                  const allowedPattern = propertyNames.pattern
                  const forbiddenPattern = propertyNames.not.pattern
                  return {
                    callable: (value) => {
                      if (value === null || typeof value !== 'object' || Array.isArray(value))
                        return false
                      const names = Object.keys(value)
                      const allowed = new RegExp(allowedPattern, 'u')
                      const forbidden = new RegExp(forbiddenPattern, 'u')
                      return (
                        names.length <= maxProperties &&
                        names.every((name) => allowed.test(name) && !forbidden.test(name))
                      )
                    },
                    bindings: { allowedPattern, forbiddenPattern, maxProperties },
                    options: { error: '自定义请求头名称或内容无效' },
                  }
                },
              },
              {
                type: 'string',
                format: 'utf16-length',
                validatorsGenerator: (schema) => {
                  const raw = schema['x-utf16-maxLength']
                  const trimmed = schema['x-trimmed-utf16-maxLength']
                  return [
                    typeof raw === 'number'
                      ? {
                          callable: (value) => value.length <= raw,
                          bindings: { raw },
                          options: { error: 'UTF-16 length exceeds the contract limit' },
                        }
                      : null,
                    typeof trimmed === 'number'
                      ? {
                          callable: (value) => value.trim().length <= trimmed,
                          bindings: { trimmed },
                          options: { error: 'trimmed UTF-16 length exceeds the contract limit' },
                        }
                      : null,
                  ].filter(Boolean)
                },
              },
              {
                type: 'object',
                format: 'conversation-snapshot',
                validatorsGenerator: () => ({
                  callable: (value) =>
                    !value.run || value.run.conversationId === value.conversation.id,
                  bindings: null,
                  options: { error: '会话快照的任务标识不一致' },
                }),
              },
              {
                type: 'object',
                format: 'run-event',
                validatorsGenerator: () => ({
                  callable: (value) =>
                    value.type === 'snapshot'
                      ? value.snapshot.conversation.id === value.conversationId &&
                        value.snapshot.sequence === value.sequence
                      : value.type !== 'run.updated' ||
                        (value.run.id === value.runId &&
                          value.run.conversationId === value.conversationId),
                  bindings: null,
                  options: { error: '事件标识或序列不一致' },
                }),
              },
              {
                type: 'array',
                format: 'unique-models',
                validatorsGenerator: () => ({
                  callable: (value) =>
                    new Set(value.map((model) => model.id.trim())).size === value.length,
                  bindings: null,
                  options: { error: '模型 ID 重复' },
                }),
              },
              {
                type: 'object',
                format: 'model-limits',
                validatorsGenerator: () => ({
                  callable: (value) => value.maxOutputTokens <= value.contextWindow,
                  bindings: null,
                  options: { error: '最大输出超过上下文长度' },
                }),
              },
            ],
          },
          fetch: {
            includeHttpResponseReturnType: false,
            forceSuccessResponse: true,
            runtimeValidation: true,
          },
        },
      },
    },
  }
})
