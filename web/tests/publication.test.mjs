import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const script = fileURLToPath(new URL('../scripts/validate-publication.mjs', import.meta.url))
const edition = '2026-12-24'
const publicationId = 'a'.repeat(32)
const candidateName = `candidates-${edition}-${publicationId}.json`

function fixture() {
  const arxiv = { id: 'arxiv', title: 'arXiv', authors: [], url: 'https://example.org/arxiv', bucket: 'arxiv' }
  const venue = { name: 'CVPR', year: 2026, track: 'Main', url: 'https://example.org/cvpr' }
  const conference = { id: 'conference', title: 'CVPR', authors: [], url: venue.url,
    bucket: 'conference', venues: [venue] }
  return {
    'feed.json': {
      schemaVersion: 2, editionId: edition, publicationId, generatedAt: edition + 'T15:00:00Z',
      candidateUrl: candidateName, counts: { arxiv: 1, conference: 1, scholar: 0 },
      sourceStatus: { arxiv: 'cached', conference: 'cached', scholar: 'disabled' },
      items: [arxiv, conference], archives: { CVPR: 'archive-CVPR.json' },
    },
    [candidateName]: {
      editionId: edition, publicationId, papers: { arxiv, conference },
      lists: { arxiv: ['arxiv'], conference: ['conference'], scholar: [] },
      settings: {
        quota: 1, venues: ['CVPR'], venueMinimum: 1, exploration: 1, negativePenalty: 0, historyDays: 90,
        weights: { arxiv: [1, 0, 0, 0], conference: [1, 0, 0, 0], scholar: [1, 0, 0, 0] },
      },
    },
    'state.json': {
      editionId: edition, publicationId, history: { [edition]: ['arxiv', 'conference'] },
      identities: { aliases: {} }, firstSeen: {}, reserve: { arxiv: [], conference: [], scholar: [] },
    },
    'archive-CVPR.json': [conference],
  }
}

async function stage(t, files) {
  const directory = await mkdtemp(join(tmpdir(), 'research-publication-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  for (const [name, data] of Object.entries(files)) {
    await writeFile(join(directory, name), typeof data === 'string' ? data : JSON.stringify(data))
  }
  return directory
}

function validate(directory, expected = edition, ...args) {
  return run(process.execPath, [script, '--directory', directory, '--edition', expected, '--quota', '1', ...args])
}

test('accepts a complete cached edition and checks the bytes of all declared files', async t => {
  const files = fixture()
  const directory = await stage(t, files)
  const { stdout, stderr } = await validate(directory)
  const fingerprint = stdout.trim()
  assert.match(fingerprint, /^[a-f0-9]{64}$/)
  assert.match(stderr, /Validated edition.*\(4 files\)/)
  await validate(directory, edition, '--fingerprint', fingerprint)
  await writeFile(join(directory, 'archive-CVPR.json'), JSON.stringify(files['archive-CVPR.json'], null, 2))
  await assert.rejects(validate(directory, edition, '--fingerprint', fingerprint), /differ from the validated predeploy files/)
})

test('rejects invalid publication files before deployment', async t => {
  const cases = [
    ['malformed JSON', files => { files['feed.json'] = '{' }, /feed\.json/],
    ['missing archive', files => { delete files['archive-CVPR.json'] }, /archive-CVPR\.json/],
    ['invalid archive', files => { files['archive-CVPR.json'] = [{}] }, /invalid conference archive/],
    ['missing candidate pool', files => { delete files[candidateName] }, /candidates-2026-12-24/],
    ['different candidate revision', files => { files[candidateName].publicationId = 'b'.repeat(32) }, /Stale candidate publication/],
    ['different state revision', files => { files['state.json'].publicationId = 'b'.repeat(32) }, /state\.json: publication does not match/],
    ['misreported counts', files => { files['feed.json'].counts.conference = 0 }, /counts do not match/],
    ['source shortage', files => {
      files['feed.json'].items.pop()
      files['feed.json'].counts.conference = 0
    }, /too few conference picks/],
  ]
  for (const [name, change, expected] of cases) {
    await t.test(name, async t => {
      const files = fixture()
      change(files)
      await assert.rejects(validate(await stage(t, files)), expected)
    })
  }
})

test('rejects an otherwise valid publication for an older edition', async t => {
  await assert.rejects(validate(await stage(t, fixture()), '2026-12-28'), /unexpected edition date/)
})
