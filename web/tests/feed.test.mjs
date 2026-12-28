import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { loadCandidatePool, loadFeed } from '../src/lib/feed.ts'

const base = new URL('https://example.org/re-search/data/')
const signal = () => new AbortController().signal
const respond = body => async () => Response.json(body)
const publishedFeed = JSON.parse(await readFile(new URL('../public/data/feed.json', import.meta.url)))

test('loads a published feed and matching pool from the configured directory', async () => {
  const request = async (url, options) => {
    assert.equal(options.signal, active)
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    assert.equal(url.href, new URL(url.pathname.split('/').at(-1), base).href)
    return new Response(await readFile(new URL('../public/data/' + url.pathname.split('/').at(-1), import.meta.url)))
  }
  const active = signal()
  const feed = await loadFeed(base, active, request)
  const pool = await loadCandidatePool(base, feed, active, request)
  assert.equal(pool.editionId, feed.editionId)
  assert.deepEqual(feed.items, publishedFeed.items)
})

test('legacy feed needs no candidate request', async () => {
  const feed = await loadFeed(base, signal(), respond({ generatedAt: publishedFeed.generatedAt, items: [] }))
  assert.equal(await loadCandidatePool(base, feed, signal(), () => assert.fail('unexpected request')), null)
})

test('rejects malformed JSON and unsafe paper links', async () => {
  await assert.rejects(loadFeed(base, signal(), async () => new Response('{')), SyntaxError)
  const paper = { ...publishedFeed.items[0], pdfUrl: 'javascript:alert(1)' }
  await assert.rejects(loadFeed(base, signal(), respond({ ...publishedFeed, items: [paper] })), /Invalid feed/)
})

test('rejects mismatched editions, unresolved records, and malformed ranking settings', async () => {
  const pool = JSON.parse(await readFile(new URL('../public/data/' + publishedFeed.candidateUrl, import.meta.url)))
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
