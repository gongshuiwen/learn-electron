import type { AgentEngine, ModelDefinition, PiEngineOptions } from '../contracts/index.ts'

export async function getOpenAIModels(): Promise<
  Array<Pick<ModelDefinition, 'id' | 'name' | 'supportsImages'>>
> {
  const { openaiProvider } = await import('@earendil-works/pi-ai/providers/openai')
  return openaiProvider()
    .getModels()
    .map(({ id, name, input }) => ({
      id,
      name,
      ...(input.includes('image') ? { supportsImages: true } : {}),
    }))
}

export async function createPiEngine(options: PiEngineOptions): Promise<AgentEngine> {
  const { createPiEngine: create } = await import('./engine.ts')
  return create(options)
}
