import {
  normalizeThinkingLevels,
  type AgentEngine,
  type ModelDefinition,
  type PiEngineOptions,
} from '../contracts/index.ts'

export async function getOpenAIModels(): Promise<
  Array<Pick<ModelDefinition, 'id' | 'name' | 'supportsImages' | 'thinkingLevels'>>
> {
  const [{ getSupportedThinkingLevels }, { openaiProvider }] = await Promise.all([
    import('@earendil-works/pi-ai'),
    import('@earendil-works/pi-ai/providers/openai'),
  ])
  return openaiProvider()
    .getModels()
    .map((model) => {
      const { id, name, input, reasoning } = model
      const thinkingLevels = reasoning
        ? normalizeThinkingLevels(getSupportedThinkingLevels(model))
        : undefined
      return {
        id,
        name,
        ...(input.includes('image') ? { supportsImages: true } : {}),
        ...(thinkingLevels ? { thinkingLevels } : {}),
      }
    })
}

export async function createPiEngine(options: PiEngineOptions): Promise<AgentEngine> {
  const { createPiEngine: create } = await import('./engine.ts')
  return create(options)
}
