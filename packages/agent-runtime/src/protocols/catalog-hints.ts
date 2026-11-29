import { getSupportedThinkingLevels, type Api, type Model } from '@earendil-works/pi-ai'
import {
  normalizeThinkingLevels,
  type ModelDefinition,
  type Protocol,
  type ThinkingLevel,
} from '../contracts/index.ts'

const catalogCache = new Map<Protocol, Promise<ReadonlyMap<string, ThinkingLevel[]>>>()

function collectCatalog(models: readonly Model<Api>[], target: Map<string, ThinkingLevel[]>): void {
  for (const model of models) {
    if (!model.reasoning) continue
    const levels = normalizeThinkingLevels(getSupportedThinkingLevels(model))
    if (!levels) continue
    const key = model.id.toLocaleLowerCase()
    if (!target.has(key)) target.set(key, levels)
  }
}

async function loadCatalog(protocol: Protocol): Promise<ReadonlyMap<string, ThinkingLevel[]>> {
  const map = new Map<string, ThinkingLevel[]>()
  if (protocol === 'openai-responses') {
    const { openaiProvider } = await import('@earendil-works/pi-ai/providers/openai')
    collectCatalog(openaiProvider().getModels(), map)
    return map
  }
  if (protocol === 'anthropic-messages') {
    const { anthropicProvider } = await import('@earendil-works/pi-ai/providers/anthropic')
    collectCatalog(anthropicProvider().getModels(), map)
    return map
  }
  if (protocol === 'google-generative') {
    const { googleProvider } = await import('@earendil-works/pi-ai/providers/google')
    collectCatalog(googleProvider().getModels(), map)
    return map
  }
  const [{ deepseekProvider }, { openaiProvider }, { anthropicProvider }, { googleProvider }] =
    await Promise.all([
      import('@earendil-works/pi-ai/providers/deepseek'),
      import('@earendil-works/pi-ai/providers/openai'),
      import('@earendil-works/pi-ai/providers/anthropic'),
      import('@earendil-works/pi-ai/providers/google'),
    ])
  collectCatalog(deepseekProvider().getModels(), map)
  collectCatalog(openaiProvider().getModels(), map)
  collectCatalog(anthropicProvider().getModels(), map)
  collectCatalog(googleProvider().getModels(), map)
  return map
}

function catalogFor(protocol: Protocol): Promise<ReadonlyMap<string, ThinkingLevel[]>> {
  let cached = catalogCache.get(protocol)
  if (!cached) {
    cached = loadCatalog(protocol)
    catalogCache.set(protocol, cached)
  }
  return cached
}

export async function enrichDiscoveredModels(
  protocol: Protocol,
  models: ModelDefinition[],
): Promise<ModelDefinition[]> {
  if (!models.length) return models
  const hints = await catalogFor(protocol)
  return models.map((model) => {
    if (model.thinkingLevels?.length) return model
    const normalizedId = model.id.toLocaleLowerCase()
    const suffix = normalizedId.includes('/')
      ? normalizedId.slice(normalizedId.indexOf('/') + 1)
      : ''
    const levels = hints.get(normalizedId) ?? (suffix ? hints.get(suffix) : undefined)
    return levels ? { ...model, thinkingLevels: [...levels] } : model
  })
}
