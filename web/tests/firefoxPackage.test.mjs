import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { build } from 'vite'

test('Firefox packages the new tab and options page without copying the publisher data', async () => {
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
    assert.deepEqual(manifest.optional_permissions, ['history'])
    assert.deepEqual(manifest.host_permissions, ['https://chansam456.github.io/*'])
    assert.deepEqual(manifest.optional_host_permissions, ['https://export.arxiv.org/*'])
    assert.ok(manifest.browser_specific_settings.gecko.id)
    assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions, {
      required: ['none'],
      optional: ['browsingActivity'],
    })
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
    async function readPageScripts(page) {
      const html = await read(page)
      const assets = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(([, asset]) => asset)
      assert.ok(assets.some(path => path.endsWith('.js')))
      assert.ok(assets.some(path => path.endsWith('.css')))
      for (const asset of assets) assert.match(asset, /^\.\/assets\//)
      const sources = await Promise.all(assets.map(read))
      return sources.filter((_, index) => assets[index].endsWith('.js')).join('')
    }

    const newTabScripts = await readPageScripts(manifest.chrome_url_overrides.newtab)
    assert.match(newTabScripts, /https:\/\/chansam456\.github\.io\/re-search\/data\//)
    assert.match(newTabScripts, /\.openOptionsPage\(\)/)
    const newTab = await read(manifest.chrome_url_overrides.newtab)
    assert.match(newTab, /<script\s+src="\.\/assets\/startup\.js"><\/script>[\s\S]*<script type="module"/)
    const startup = await read('assets/startup.js')
    for (const [stored, expected] of [
      ['{"theme":"light","savedCount":4}', { theme: 'light', savedCount: '4' }],
      ['{"theme":"dark","savedCount":0,"finishedCount":0,"season":"Fall"}',
        { theme: 'dark', savedCount: '0', finishedCount: '0', season: 'Fall' }],
      ['{"theme":"light","savedCount":4,"finishedCount":27,"season":"Winter"}',
        { theme: 'light', savedCount: '4', finishedCount: '27', season: 'Winter' }],
      ['{"theme":"light","savedCount":4,"finishedCount":-1,"season":"invalid"}',
        { theme: 'light', savedCount: '4' }],
      ['{"theme":"light","savedCount":-1}', {}],
      ['invalid JSON', {}],
      [null, {}],
    ]) {
      const dataset = {}
      runInNewContext(startup, {
        localStorage: { getItem: key => key === 'research:startup:v1' ? stored : null },
        document: { documentElement: { dataset } },
      })
      assert.deepEqual(dataset, expected)
    }

    assert.deepEqual(manifest.options_ui, { page: 'options.html', open_in_tab: false })
    const options = await read(manifest.options_ui.page)
    assert.match(options, /id="enable-recent"/)
    assert.match(options, /id="dark-mode" type="checkbox"/)
    assert.match(options, /<select id="maple-season"/)
    assert.match(options, /id="recent-days" type="number"/)
    assert.match(options, /id="export-reading"/)
    assert.match(options, /id="import-reading"/)
    assert.match(options, /id="reset-reading"/)
    assert.match(options, /<dialog id="confirm-reset"/)
    assert.match(options, /<dialog id="replace-reading"/)
    await readPageScripts(manifest.options_ui.page)
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
})
