import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { loadCandidatePool, loadFeed } from '../src/lib/feed.ts'

const base = new URL('https://example.org/re-search/data/')
const fixtureDir = new URL('./fixtures/feed/', import.meta.url)
const readFixture = name => readFile(new URL(name, fixtureDir), 'utf8')
const signal = () => new AbortController().signal
const respond = body => async () => Response.json(body)
const publishedFeed = JSON.parse(await readFixture('feed.json'))

test('loads a published feed and matching pool from the configured directory', async () => {
  const request = async (url, options) => {
    assert.equal(options.signal, active)
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.cache, 'no-cache')
    const name = url.pathname.split('/').at(-1)
    assert.ok(name === 'feed.json' || name === publishedFeed.candidateUrl)
    assert.equal(url.href, new URL(name, base).href)
    return new Response(await readFixture(name))
  }
  const active = signal()
  const feed = await loadFeed(base, active, request)
  const pool = await loadCandidatePool(base, feed, active, request)
  assert.equal(pool.editionId, feed.editionId)
  assert.deepEqual(feed.items, publishedFeed.items)
  assert.deepEqual(pool.lists.arxiv, [feed.items[0].id])
})

test('legacy feed needs no candidate request', async () => {
  const feed = await loadFeed(base, signal(), respond({ generatedAt: publishedFeed.generatedAt, items: [] }))
  assert.equal(await loadCandidatePool(base, feed, signal(), () => assert.fail('unexpected request')), null)
})

test('rejects candidate pools from a different publication of the same edition', async () => {
  const legacyPool = JSON.parse(await readFixture(publishedFeed.candidateUrl))
  const first = await loadFeed(base, signal(), respond({ ...publishedFeed, publicationId: 'first' }))
  const second = await loadFeed(base, signal(), respond({ ...publishedFeed, publicationId: 'second' }))
  const firstPool = { ...legacyPool, publicationId: first.publicationId }
  const secondPool = { ...legacyPool, publicationId: second.publicationId }

  await assert.rejects(loadCandidatePool(base, first, signal(), respond(secondPool)), /Stale candidate publication/)
  await assert.rejects(loadCandidatePool(base, second, signal(), respond(firstPool)), /Stale candidate publication/)
  await assert.rejects(loadCandidatePool(base, first, signal(), respond(legacyPool)), /Stale candidate publication/)
  await assert.rejects(loadCandidatePool(base, publishedFeed, signal(), respond(firstPool)), /Stale candidate publication/)
  assert.deepEqual(await loadCandidatePool(base, first, signal(), respond(firstPool)), firstPool)
})

test('rejects malformed publication IDs in feed and candidate data', async () => {
  const legacyPool = JSON.parse(await readFixture(publishedFeed.candidateUrl))
  for (const publicationId of [null, 42, '', ' ']) {
    await assert.rejects(loadFeed(base, signal(), respond({ ...publishedFeed, publicationId })), /Invalid feed/)
    await assert.rejects(loadCandidatePool(base, publishedFeed, signal(),
      respond({ ...legacyPool, publicationId })), /Invalid candidate/)
  }
})

test('rejects malformed JSON and unsafe paper links', async () => {
  await assert.rejects(loadFeed(base, signal(), async () => new Response('{')), SyntaxError)
  const paper = { ...publishedFeed.items[0], pdfUrl: 'javascript:alert(1)' }
  await assert.rejects(loadFeed(base, signal(), respond({ ...publishedFeed, items: [paper] })), /Invalid feed/)
})

test('rejects mismatched editions, unresolved records, and malformed ranking settings', async () => {
  const pool = JSON.parse(await readFixture(publishedFeed.candidateUrl))
  await assert.rejects(loadCandidatePool(base, { ...publishedFeed, editionId: '2000-01-01' }, signal(), respond(pool)), /Stale/)
  pool.lists.arxiv.push('constructor')
  await assert.rejects(loadCandidatePool(base, publishedFeed, signal(), respond(pool)), /Invalid candidate/)
  pool.lists.arxiv.pop()
  pool.settings.weights.arxiv.pop()
  await assert.rejects(loadCandidatePool(base, publishedFeed, signal(), respond(pool)), /Invalid candidate/)
})

test('candidate requests stay inside the data directory and reject redirects', async () => {
  for (const candidateUrl of ['../feed.json', 'https://other.org/data/pool.json', '..%2fpool.json', '%252e%252e/pool.json']) {
    await assert.rejects(loadCandidatePool(base, { ...publishedFeed, candidateUrl }, signal(),
      () => assert.fail('unsafe request')), /outside/)
  }
  const redirect = new Response('{}')
  Object.defineProperty(redirect, 'url', { value: 'https://other.org/pool.json' })
  await assert.rejects(loadCandidatePool(base, publishedFeed, signal(), async () => redirect), /Could not load/)
})

test('cancellation discards a response that finishes after the request was aborted', async () => {
  const controller = new AbortController()
  const pending = loadFeed(base, controller.signal, async () => ({
    ok: true,
    json: async () => {
      controller.abort()
      return publishedFeed
    },
  }))
  await assert.rejects(pending, { name: 'AbortError' })
})
