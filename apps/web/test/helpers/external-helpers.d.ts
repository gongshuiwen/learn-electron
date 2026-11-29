import type { Page } from '@playwright/test'
import type { ChatGPTOAuth } from '@learn-electron/chatgpt-auth'

declare module '../../../../scripts/openapi.mjs' {
  export interface OpenApiOperation {
    operationId?: string
    responses: Record<string, { content?: Record<string, unknown> }>
  }
  export interface OpenApiDocument {
    paths: Record<string, Record<string, OpenApiOperation | undefined>>
  }
  export function loadOpenApi(): Promise<OpenApiDocument>
}

declare module '../../../../scripts/test/helpers/draft-saves.mjs' {
  export function observeDraftSaves(page: Page): Promise<void>
}

declare module '../../../server/test/helpers/chatgpt.mjs' {
  export interface OAuthFixtureContext {
    after(fn: () => void | Promise<void>): void
  }
  export interface OAuthRequestRecord {
    authorization: string | undefined
    body: {
      input?: unknown
      [key: string]: unknown
    }
  }
  export interface OAuthFixture {
    issuer: string
    resource: string
    modelId: string
    codes: Map<string, URLSearchParams>
    calls: number
    requests: OAuthRequestRecord[]
    revoked: Array<string | null>
    tokenError: unknown
    tokenErrorStatus: number
    oauth: ChatGPTOAuth
  }
  export function oauthFixture(context: OAuthFixtureContext): Promise<OAuthFixture>
}

declare module '../../../server/test/helpers/model-provider.mjs' {
  export interface ModelProviderContext {
    after(fn: () => void | Promise<void>): void
  }
  export interface ModelProviderMessage {
    role?: string
    content: string | Array<Record<string, unknown>>
  }
  export interface ModelProviderRequest {
    path: string
    headers: Record<string, string | string[] | undefined>
    body: {
      model?: string
      messages: ModelProviderMessage[]
      [key: string]: unknown
    }
  }
  export interface ModelProviderFixture {
    url: string
    calls: number
    hold: boolean
    gate: PromiseWithResolvers<void> | null
    holdCatalog: boolean
    catalogStarted: PromiseWithResolvers<void>
    catalogGate: PromiseWithResolvers<void> | null
    status: number
    requests: ModelProviderRequest[]
  }
  export function modelProvider(context: ModelProviderContext): Promise<ModelProviderFixture>
  export const samplePng: string
}
