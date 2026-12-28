import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { build } from 'vite'

test('Firefox packages a local new tab and assets without copying the publisher data', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'research-firefox-package-'))
  try {
    await build({
      root: fileURLToPath(new URL('..', import.meta.url)),
      mode: 'firefox',
      logLevel: 'silent',
      build: { outDir },
    })
    const read = path => readFile(join(outDir, path), 'utf8')
    const manifest = JSON.parse(await read('manifest.json'))
    assert.equal(manifest.manifest_version, 3)
    assert.deepEqual(manifest.permissions, ['storage'])
    assert.deepEqual(manifest.host_permissions, ['https://chansam456.github.io/*'])
    assert.ok(manifest.browser_specific_settings.gecko.id)
    assert.equal(manifest.chrome_url_overrides.newtab, 'index.html')
    assert.deepEqual(manifest.background, { scripts: ['background.js'], type: 'module' })
    const background = await read(manifest.background.scripts[0])
    assert.match(background, /onMessage\.addListener/)
    for (const [, asset] of background.matchAll(/from\s*"([^"]+)"/g)) {
      assert.match(asset, /^\.\/assets\//)
      await read(asset)
    }
    assert.ok(!(await readdir(outDir)).includes('data'))
    for (const icon of new Set(Object.values(manifest.icons))) {
      assert.match(await read(icon), /<svg/)
    }
    const html = await read(manifest.chrome_url_overrides.newtab)
    const assets = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(([, asset]) => asset)
    assert.ok(assets.some(path => path.endsWith('.js')))
    assert.ok(assets.some(path => path.endsWith('.css')))
    for (const asset of assets) {
      assert.match(asset, /^\.\/assets\//)
      await read(asset)
    }
    const scripts = await Promise.all(assets.filter(path => path.endsWith('.js')).map(read))
    assert.match(scripts.join(''), /https:\/\/chansam456\.github\.io\/re-search\/data\//)
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
})
