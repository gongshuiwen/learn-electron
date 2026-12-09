import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join } from 'node:path'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv from 'ajv/dist/2020.js'
import { _ } from 'ajv/dist/compile/codegen/index.js'
import standaloneCode from 'ajv/dist/standalone/index.js'
import { build } from 'esbuild'
import { compile } from 'json-schema-to-typescript'
import { format } from 'oxfmt'
import { loadOpenApi, resolveReference } from './openapi.mjs'

const root = new URL('../../', import.meta.url)
const output = fileURLToPath(new URL('apps/server/src/contracts/generated/', root))
const banner =
  '// Generated from api/openapi.yaml. DO NOT EDIT.\n// Run pnpm run generate:server-api.\n'
const schemaId = 'urn:ashore:http'
const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'])

function schemaName(schema) {
  const name = schema?.$ref?.replace('#/components/schemas/', '')
  if (!name || name === schema.$ref)
    throw new Error('HTTP payloads must reference a component schema')
  return name
}

function jsonSchema(value) {
  if (Array.isArray(value)) return value.map(jsonSchema)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      key === '$ref' ? entry.replace('#/components/schemas/', '#/$defs/') : jsonSchema(entry),
    ]),
  )
}

async function formatted(name, text, options) {
  const result = await format(name, text, options)
  if (result.errors.length) throw new Error(`Cannot format generated ${name}`)
  return result.code
}

export async function renderServerApi(document) {
  // Validate a clone: the parser dereferences objects in place.
  await SwaggerParser.validate(structuredClone(document))
  const schemas = document.components.schemas
  const names = Object.keys(schemas)
  const definitions = jsonSchema(schemas)
  const schema = {
    $id: schemaId,
    title: 'HttpSchemas',
    type: 'object',
    properties: Object.fromEntries(names.map((name) => [name, { $ref: `#/$defs/${name}` }])),
    required: names,
    $defs: definitions,
  }
  const ajv = new Ajv({ inlineRefs: false, code: { source: true, esm: true, lines: true } })
  // These explicit OpenAPI extensions retain the existing JavaScript string.length contract.
  for (const [keyword, trimmed] of [
    ['x-utf16-maxLength', false],
    ['x-trimmed-utf16-maxLength', true],
  ]) {
    ajv.addKeyword({
      keyword,
      type: 'string',
      schemaType: 'number',
      metaSchema: { type: 'integer', minimum: 0 },
      code(context) {
        const { data, schemaCode } = context
        context.fail(
          trimmed ? _`${data}.trim().length > ${schemaCode}` : _`${data}.length > ${schemaCode}`,
        )
      },
    })
  }
  ajv.addSchema({ $id: schemaId, $defs: definitions })
  const exports = Object.fromEntries(names.map((name) => [name, `${schemaId}#/$defs/${name}`]))
  const validators = standaloneCode(ajv, exports)
  const declarations = names
    .map(
      (name) => `export declare function ${name}(value: unknown): value is HttpSchemas['${name}']`,
    )
    .join('\n')
  const operations = {}
  const pathParameters = {}
  for (const [path, item] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (!methods.has(method)) continue
      const id = operation.operationId
      if (!id || operations[id]) throw new Error(`Missing or duplicate operationId: ${path}`)
      const parameters = [...(item.parameters ?? []), ...(operation.parameters ?? [])].map(
        (value) => resolveReference(document, value),
      )
      const params = parameters.filter((parameter) => parameter.in === 'path')
      if (params.length)
        pathParameters[id] = {
          type: 'object',
          properties: Object.fromEntries(
            params.map((parameter) => [parameter.name, jsonSchema(parameter.schema)]),
          ),
          required: params
            .filter((parameter) => parameter.required)
            .map((parameter) => parameter.name),
        }
      const responses = {}
      let eventSchema
      for (const [status, raw] of Object.entries(operation.responses)) {
        const response = resolveReference(document, raw)
        const json = response.content?.['application/json']
        responses[status] = json ? schemaName(json.schema) : null
        const events = response.content?.['text/event-stream']?.['x-event-schema']
        if (events) eventSchema = schemaName(events)
      }
      const body = resolveReference(document, operation.requestBody)
      operations[id] = {
        method: method.toUpperCase(),
        path,
        // Preserve v1's regex path matching and deferred body parsing in Fastify.
        url: path.replace(/\{([^}]+)\}/g, (_match, name) => {
          const parameter = parameters.find((value) => value.in === 'path' && value.name === name)
          if (!parameter?.schema?.pattern) throw new Error(`Missing path pattern: ${path}`)
          return `:${name}(${parameter.schema.pattern})`
        }),
        request: body ? schemaName(body.content['application/json'].schema) : null,
        successStatus: Number(Object.keys(responses).find((status) => /^2\d\d$/.test(status))),
        responses,
        ...(operation['x-max-body-bytes'] ? { maxBodyBytes: operation['x-max-body-bytes'] } : {}),
        ...(eventSchema ? { eventSchema } : {}),
      }
    }
  }
  const titleLimit = schemas.UpdateConversationRequest.properties.title['x-trimmed-utf16-maxLength']
  const metadata = `${banner}
export type { HttpPathParameters } from './types.ts'
export const API_VERSION = ${JSON.stringify(schemas.ApiVersion.const)} as const
export const API_PREFIX = ${JSON.stringify(document.servers[0].url)}
export const MAX_BODY_BYTES = ${JSON.stringify(document['x-max-body-bytes'])}
export const MAX_CONVERSATION_TITLE_LENGTH = ${JSON.stringify(titleLimit)}
export const ATTACHMENT_LIMITS = ${JSON.stringify(document['x-attachment-limits'])} as const
export const httpOperations = ${JSON.stringify(operations, null, 2)} as const
`
  const options = JSON.parse(await readFile(new URL('.oxfmtrc.json', root), 'utf8'))
  const [bundled, typesCode, validatorsDts, httpCode] = await Promise.all([
    build({
      stdin: { contents: validators, resolveDir: fileURLToPath(root) },
      bundle: true,
      platform: 'browser',
      format: 'esm',
      target: 'es2022',
      write: false,
      minify: true,
      legalComments: 'none',
    }),
    compile(
      {
        ...schema,
        $defs: {
          ...definitions,
          HttpPathParameters: {
            type: 'object',
            properties: pathParameters,
            required: Object.keys(pathParameters),
          },
        },
      },
      'HttpSchemas',
      {
        bannerComment: banner.trim(),
        additionalProperties: false,
        ignoreMinAndMaxItems: true,
        unknownAny: true,
        format: false,
        unreachableDefinitions: true,
      },
    ).then((compiled) => formatted('types.ts', compiled, options)),
    formatted(
      'validators.d.ts',
      `${banner}import type { HttpSchemas } from './types.ts'\n${declarations}\n`,
      options,
    ),
    formatted('http.ts', metadata, options),
  ])
  return {
    'types.ts': typesCode,
    'validators.js': banner + bundled.outputFiles[0].text,
    'validators.d.ts': validatorsDts,
    'http.ts': httpCode,
  }
}

export async function syncServerApiFiles(files, { check = false, target = output } = {}) {
  if (!check) await mkdir(target, { recursive: true })
  for (const [name, content] of Object.entries(files)) {
    const destination = join(target, name)
    if (check) {
      const existing = await readFile(destination, 'utf8').catch((error) => {
        if (error.code === 'ENOENT') return ''
        throw error
      })
      if (existing !== content)
        throw new Error(`${name} is stale; run pnpm run generate:server-api`)
    } else await writeFile(destination, content)
  }
}

export async function generateServerApi({ check = false, target = output } = {}) {
  const document = await loadOpenApi()
  const files = await renderServerApi(document)
  await syncServerApiFiles(files, { check, target })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await generateServerApi({ check: process.argv.includes('--check') })
  console.log(
    process.argv.includes('--check') ? 'Server API is up to date' : 'Generated server API',
  )
}
