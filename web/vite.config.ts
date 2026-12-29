import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

function firefoxPackage(): Plugin {
  return {
    name: 'research-firefox-package',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler: html => html.replace('src="/src/main.tsx"', 'src="/extension/main.tsx"'),
    },
    generateBundle() {
      for (const fileName of ['manifest.json', 'icon.svg']) {
        const source = readFileSync(new URL('./extension/' + fileName, import.meta.url))
        this.emitFile({ type: 'asset', fileName, source })
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const firefox = mode === 'firefox'
  return {
    base: firefox ? './' : '/re-search/',
    publicDir: firefox ? false : 'public',
    build: firefox ? {
      outDir: 'dist-firefox',
      rolldownOptions: {
        input: {
          index: fileURLToPath(new URL('./index.html', import.meta.url)),
          options: fileURLToPath(new URL('./options.html', import.meta.url)),
          background: fileURLToPath(new URL('./extension/background.ts', import.meta.url)),
        },
        output: {
          entryFileNames: chunk => chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
        },
      },
    } : undefined,
    devtools: { apply: 'serve' },
    plugins: [react(), firefox && firefoxPackage()],
  }
})
