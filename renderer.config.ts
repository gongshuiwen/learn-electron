import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin, UserConfig } from 'vite'
import { devGitInfoPlugin } from './scripts/dev/git-info.ts'

const repoRoot = fileURLToPath(new URL('.', import.meta.url))
const rootPackage = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version?: unknown }
const appVersion =
  typeof rootPackage.version === 'string' && rootPackage.version ? rootPackage.version : '0.0.0'

function contentSecurityPolicy(): Plugin {
  return {
    name: 'renderer-content-security-policy',
    transformIndexHtml(html, context) {
      // React Fast Refresh and Vite's CSS updates need inline content in development.
      const development = Boolean(context.server)
      const policy = [
        "default-src 'self'",
        `script-src 'self'${development ? " 'unsafe-inline'" : ''}`,
        `style-src 'self'${development ? " 'unsafe-inline'" : ''}`,
        `connect-src 'self'${development ? ' app://desktop ws://localhost:* ws://127.0.0.1:*' : ''}`,
        "img-src 'self' data:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'none'",
        "frame-src 'none'",
      ].join('; ')

      return html.replace('__CSP__', policy)
    },
  }
}

export function rendererConfig(): UserConfig {
  return {
    define: { __APP_VERSION__: JSON.stringify(appVersion) },
    resolve: { alias: { '@': fileURLToPath(new URL('./apps/web/src', import.meta.url)) } },
    plugins: [react(), tailwindcss(), contentSecurityPolicy(), devGitInfoPlugin(repoRoot)],
    server: { host: '127.0.0.1' },
    build: {
      minify: true,
      // 生产 CSP 维持 default-src 'self'（不放宽 font-src data:），禁止小体积字体被内联为 data URI
      assetsInlineLimit: (filePath) =>
        /\.(?:woff2?|ttf|otf)$/i.test(filePath) ? false : undefined,
    },
  }
}
