import { fileURLToPath } from 'node:url'
import SwaggerParser from '@apidevtools/swagger-parser'

const source = new URL('../../api/openapi.yaml', import.meta.url)

export function loadOpenApi(sourceUrl = source) {
  return SwaggerParser.bundle(fileURLToPath(sourceUrl), { resolve: { http: false } })
}

export function resolveReference(document, value) {
  if (!value?.$ref) return value
  if (!value.$ref.startsWith('#/')) throw new Error('Expected an internal reference after bundling')
  return value.$ref
    .slice(2)
    .split('/')
    .reduce((entry, key) => entry[key], document)
}

export function clientMetadata(document) {
  const keywords = new Set([
    'minimum',
    'maximum',
    'maxItems',
    'x-utf16-maxLength',
    'x-trimmed-utf16-maxLength',
  ])
  const constraints = {}
  for (const [name, schema] of Object.entries(document.components.schemas)) {
    const properties = {}
    for (const [key, property] of Object.entries(schema.properties ?? {})) {
      const limits = Object.fromEntries(
        Object.entries({ ...resolveReference(document, property), ...property }).filter(
          ([keyword]) => keywords.has(keyword),
        ),
      )
      if (Object.keys(limits).length) properties[key] = limits
    }
    if (Object.keys(properties).length) constraints[name] = properties
  }
  return {
    API_VERSION: document.components.schemas.ApiVersion.const,
    API_PREFIX: document.servers[0].url,
    ATTACHMENT_LIMITS: document['x-attachment-limits'],
    httpConstraints: constraints,
  }
}
