import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { loadCandidatePool, loadFeed } from '../src/lib/feed.ts'
import { isBucket, isCount, isEditionId, isPaper, isRecord, strings } from '../src/lib/papers.ts'
import { buckets } from '../src/lib/ranking.ts'

async function validatePublication({ directory, url, edition, quota }) {
  const base = directory ? new URL('https://publication.invalid/') : new URL(url)
  assert(base.pathname.endsWith('/') && !base.search && !base.hash && !base.username && !base.password,
    'Expected a data URL ending in /')
  assert(['http:', 'https:'].includes(base.protocol), 'Expected an HTTP or HTTPS data URL')
  const local = directory && pathToFileURL(resolve(directory) + sep)
  const hashes = new Map()
  const signal = AbortSignal.timeout(60_000)
  const cacheKey = String(Date.now())
  async function request(resource, options) {
    const name = resource.pathname.slice(base.pathname.length)
    assert(/^[\w.-]+\.json$/.test(name), 'Expected a JSON filename in the data directory')
    let bytes
    try {
      if (local) {
        bytes = await readFile(new URL(name, local), { signal })
      } else {
        const target = new URL(resource)
        target.searchParams.set('publication-check', cacheKey)
        const response = await fetch(target, options)
        assert(response.ok, 'HTTP ' + response.status)
        bytes = Buffer.from(await response.arrayBuffer())
      }
      const data = JSON.parse(bytes.toString('utf8'))
      hashes.set(name, createHash('sha256').update(bytes).digest('hex'))
      return { ok: true, url: resource.href, json: () => data }
    } catch (error) {
      throw new Error(name + ': ' + error.message, { cause: error })
    }
  }

  const feed = await loadFeed(base, signal, request)
  assert.equal(feed.schemaVersion, 2, 'feed.json: expected schema version 2')
  assert.equal(feed.editionId, edition, 'feed.json: unexpected edition date')
  assert(Date.parse(feed.generatedAt) >= Date.parse(edition), 'feed.json: generated before the expected edition')
  assert(/^[a-f0-9]{32}$/.test(feed.publicationId ?? ''), 'feed.json: missing or invalid publication ID')
  assert.equal(feed.candidateUrl, `candidates-${edition}-${feed.publicationId}.json`, 'feed.json: unexpected candidate filename')
  const pool = await loadCandidatePool(base, feed, signal, request)
  assert.equal(pool.settings.quota, quota, 'Candidate pool: quota does not match the publisher configuration')

  const counts = Object.fromEntries(buckets.map(bucket => [bucket, 0]))
  for (const paper of feed.items) {
    assert(isBucket(paper.bucket), `feed.json: missing source bucket for ${paper.id}`)
    assert(pool.lists[paper.bucket].includes(paper.id), `feed.json: ${paper.id} is missing from the ${paper.bucket} candidate list`)
    counts[paper.bucket]++
  }
  assert.deepEqual(feed.counts, counts, 'feed.json: counts do not match the published papers')
  for (const bucket of buckets) {
    const status = feed.sourceStatus?.[bucket]
    assert(['ok', 'partial', 'cached', 'failed'].includes(status) || (bucket === 'scholar' && status === 'disabled'),
      `feed.json: invalid source status for ${bucket}`)
    console.error(`${bucket}: ${counts[bucket]}/${pool.settings.quota} (${status})`)
    const expected = status === 'disabled' ? 0 : pool.settings.quota
    assert(counts[bucket] <= expected, `feed.json: too many ${bucket} picks`)
    if (bucket !== 'scholar') {
      assert.equal(counts[bucket], expected, `feed.json: too few ${bucket} picks`)
    }
  }
  for (const venue of pool.settings.venues) {
    const count = feed.items.filter(paper => paper.bucket === 'conference' && paper.venues?.some(row => row.name === venue)).length
    if (count < pool.settings.venueMinimum) {
      console.error(`Conference coverage: ${venue} has ${count}/${pool.settings.venueMinimum} picks`)
    }
  }

  async function readJson(name) {
    const response = await request(new URL(name, base), { signal, redirect: 'error', cache: 'no-cache', credentials: 'omit' })
    return response.json()
  }
  const state = await readJson('state.json')
  assert(isRecord(state), 'state.json: expected a JSON object')
  assert.equal(state.editionId, feed.editionId, 'state.json: edition does not match feed.json')
  assert.equal(state.publicationId, feed.publicationId, 'state.json: publication does not match feed.json')
  assert(isRecord(state.history) && Object.values(state.history).every(strings), 'state.json: invalid edition history')
  assert.deepEqual(state.history[edition], feed.items.map(paper => paper.id), 'state.json: edition history does not match the picks')
  assert(isRecord(state.identities) && isRecord(state.identities.aliases), 'state.json: missing paper identities')
  assert((state.checkpoints === undefined || isRecord(state.checkpoints)) && isRecord(state.firstSeen),
    'state.json: invalid source checkpoints or first-seen dates')
  assert(isRecord(state.reserve) && buckets.every(bucket => Array.isArray(state.reserve[bucket])),
    'state.json: missing source reserve')

  assert(isRecord(feed.archives), 'feed.json: expected an archive map')
  for (const [venue, name] of Object.entries(feed.archives)) {
    assert(pool.settings.venues.includes(venue) && name === `archive-${venue}.json`, `feed.json: invalid archive link for ${venue}`)
    const archive = await readJson(name)
    assert(Array.isArray(archive) && archive.length && archive.every(paper =>
      isPaper(paper) && paper.venues?.some(row => row.name === venue)), `${name}: invalid conference archive`)
  }

  const manifest = [...hashes].sort(([first], [second]) => first.localeCompare(second, 'en'))
  const fingerprint = createHash('sha256').update(JSON.stringify(manifest)).digest('hex')
  console.error(`Validated edition ${edition}, publication ${feed.publicationId} (${hashes.size} files)`)
  return fingerprint
}

try {
  const { values: options } = parseArgs({ options: {
    directory: { type: 'string' },
    url: { type: 'string' },
    edition: { type: 'string' },
    quota: { type: 'string' },
    fingerprint: { type: 'string' },
  } })
  assert(Boolean(options.directory) !== Boolean(options.url), 'Pass exactly one of --directory and --url')
  assert(isEditionId(options.edition), 'Pass the expected --edition in YYYY-MM-DD format')
  const quota = Number(options.quota)
  assert(isCount(quota) && quota > 0, 'Pass a positive source --quota')
  assert(!options.url || options.fingerprint, 'Pass the predeploy --fingerprint when checking a public URL')
  const fingerprint = await validatePublication({ ...options, quota })
  if (options.fingerprint) {
    assert.equal(fingerprint, options.fingerprint, 'Publication files differ from the validated predeploy files')
  }
  console.log(fingerprint)
} catch (error) {
  console.error('Publication validation failed: ' + error.message)
  process.exitCode = 1
}
