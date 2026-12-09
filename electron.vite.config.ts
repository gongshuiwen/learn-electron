import { defineConfig } from 'electron-vite'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { mergeConfig, type Plugin } from 'vite'
import { rendererConfig } from './renderer.config.ts'

function backendDevBuild(): Plugin {
  return {
    name: 'desktop-backend-build',
    async buildStart() {
      for (const source of [
        './apps/server/src',
        './packages/agent-runtime/src',
        './packages/chatgpt-auth/src',
        './apps/server/package.json',
        './packages/agent-runtime/package.json',
        './packages/chatgpt-auth/package.json',
        './scripts/build/build-node.mjs',
      ]) {
        this.addWatchFile(fileURLToPath(new URL(source, import.meta.url)))
      }
      // electron-vite restarts Electron after the main build completes.
      await new Promise<void>((resolve, reject) => {
        const child = spawn(process.execPath, ['scripts/build/build-node.mjs'], {
          cwd: fileURLToPath(new URL('.', import.meta.url)),
          stdio: 'inherit',
          windowsHide: true,
        })
        child.once('error', reject)
        child.once('close', (code, signal) => {
          if (code === 0) resolve()
          else reject(new Error(`Backend build failed (${signal ?? code})`))
        })
      })
    },
  }
}

// Externalize only runtime dependencies declared in the root Electron manifest;
// workspace packages and non-root dependencies stay bundled regardless of cwd.
const rootPackage = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { dependencies?: Record<string, string> }

const mainExternalDeps = Object.keys(rootPackage.dependencies ?? {}).flatMap((dep) => [
  dep,
  new RegExp(`^${dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/.+`),
])

export default defineConfig(({ command }) => ({
  main: {
    plugins: command === 'serve' ? [backendDevBuild()] : [],
    build: {
      outDir: fileURLToPath(new URL('./out/main', import.meta.url)),
      emptyOutDir: true,
      externalizeDeps: false,
      sourcemap: command === 'serve' ? 'inline' : false,
      rolldownOptions: {
        external: mainExternalDeps,
        input: fileURLToPath(new URL('./apps/desktop/src/main/index.ts', import.meta.url)),
      },
    },
  },
  preload: {
    build: {
      outDir: fileURLToPath(new URL('./out/preload', import.meta.url)),
      emptyOutDir: true,
      externalizeDeps: false,
      sourcemap: command === 'serve' ? 'inline' : false,
      // Sandboxed preload scripts must use CommonJS, even when the main process is ESM.
      rolldownOptions: {
        input: fileURLToPath(new URL('./apps/desktop/src/preload/index.ts', import.meta.url)),
        output: { format: 'cjs', entryFileNames: 'index.cjs' },
      },
    },
  },
  renderer: mergeConfig(rendererConfig(), {
    root: fileURLToPath(new URL('./apps/web', import.meta.url)),
    build: {
      outDir: fileURLToPath(new URL('./out/renderer', import.meta.url)),
      emptyOutDir: true,
      rolldownOptions: { input: fileURLToPath(new URL('./apps/web/index.html', import.meta.url)) },
    },
  }),
}))
