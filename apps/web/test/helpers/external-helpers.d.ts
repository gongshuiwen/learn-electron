import type { Page } from '@playwright/test'

declare module '../../../../scripts/codegen/openapi.mjs' {
  export interface OpenApiOperation {
    operationId?: string
    responses: Record<string, { content?: Record<string, unknown> }>
  }
  export interface OpenApiDocument {
    paths: Record<string, Record<string, OpenApiOperation | undefined>>
  }
  export function loadOpenApi(): Promise<OpenApiDocument>
}

declare module '../../../../test/helpers/draft-saves.mjs' {
  export function observeDraftSaves(page: Page): Promise<void>
}
