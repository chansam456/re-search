import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arxivPaperId, isRecentDays, loadRecentEntries, resolveRecentMetadata } from '../src/lib/recentHistory.ts'
import { createFirefoxRecentHistory } from '../extension/recentHistory.ts'

const day = 86_400_000
const now = Date.UTC(2026, 11, 28)
const signal = new AbortController().signal

test('recognizes modern and legacy paper URLs and rejects non-paper URLs', () => {
  for (const [url, id] of [
    ['https://arxiv.org/abs/2601.01234v1', '2601.01234'],
    ['https://www.arxiv.org/pdf/2601.01234v2.pdf?download#page=2', '2601.01234'],
    ['http://arxiv.org/html/2601.01234v2', '2601.01234'],
    ['https://arxiv.org/pdf/math.GT/0101001v2.pdf', 'math.GT/0101001'],
    ['https://arxiv.org/abs/hep-th/9901001', 'hep-th/9901001'],
    ['https://arxiv.org/search/?query=2601.01234', undefined],
    ['https://arxiv.org/abs/2601.01234.pdf', undefined],
    ['https://arxiv.org/list/cs.LG/recent', undefined],
    ['https://arxiv.org.evil.example/abs/2601.01234', undefined],
    ['https://other.example/arxiv.org/abs/2601.01234', undefined],
    ['ftp://arxiv.org/abs/2601.01234', undefined],
    ['not a URL', undefined],
  ]) assert.equal(arxivPaperId(url), id, url)
})

test('groups versions and formats by paper and preserves the latest URL and a useful title', async () => {
  const latestUrl = 'https://arxiv.org/pdf/2601.01234v3.pdf#page=2'
  const entries = await loadRecentEntries({
    async search() {
      return [
        { url: latestUrl, title: '2601.01234v3.pdf', lastVisitTime: now - 1 },
        { url: 'https://arxiv.org/html/2601.01234v2', title: 'HTML title', lastVisitTime: now - 100 },
        { url: 'https://arxiv.org/abs/2601.01234v1', title: '[2601.01234] A paper title', lastVisitTime: now - day },
        { url: 'https://arxiv.org/abs/2601.01235', lastVisitTime: now - 2 },
        { url: 'https://example.org/abs/2601.01234', title: 'arxiv.org', lastVisitTime: now },
      ]
    },
  }, 30, now, signal)
  assert.deepEqual(entries, [
    { arxivId: '2601.01234', lastVisitedUrl: latestUrl, lastVisitedAt: now - 1, title: 'A paper title' },
    { arxivId: '2601.01235', lastVisitedUrl: 'https://arxiv.org/abs/2601.01235', lastVisitedAt: now - 2 },
  ])
})

test('extends a full history query with fixed bounds and applies the requested rolling cutoff', async () => {
  const queries = []
  const history = {
    async search(query) {
      queries.push(query)
      if (queries.length === 1) return Array.from({ length: query.maxResults }, () => ({}))
      return [
        { url: 'https://arxiv.org/abs/2501.01234', lastVisitTime: now - 365 * day },
        { url: 'https://arxiv.org/abs/2501.01235', lastVisitTime: now - 365 * day + 1 },
        { url: 'https://arxiv.org/abs/2501.01236', lastVisitTime: now + 1 },
      ]
    },
  }
  const entries = await loadRecentEntries(history, 365, now, signal)
  assert.deepEqual(entries.map(row => row.arxivId), ['2501.01235'])
  assert.equal(queries.length, 2)
  assert.ok(queries[1].maxResults > queries[0].maxResults)
  for (const query of queries) {
    assert.equal(query.text, 'arxiv.org')
    assert.equal(query.startTime, now - 365 * day)
    assert.equal(query.endTime, now)
  }
})

test('allows only whole-day preferences from 1 to 365', () => {
  for (const value of [1, 30, 365]) assert.equal(isRecentDays(value), true)
  for (const value of [undefined, '30', 0, 1.5, 366, Infinity, NaN]) assert.equal(isRecentDays(value), false)
})

test('checks and requests both arXiv host access and browsing activity consent', async () => {
  const calls = []
  const history = createFirefoxRecentHistory({
    permissions: {
      getAll: async () => ({ data_collection: ['browsingActivity'] }),
      contains: async value => { calls.push(['contains', value]); return false },
      request: async value => { calls.push(['request', value]); return true },
    },
    storage: { local: { get: async () => ({}) } },
  })
  assert.equal(await history.hasMetadataPermission(), false)
  assert.equal(await history.requestMetadataPermission(), true)
  assert.deepEqual(calls, [
    ['contains', { origins: ['https://export.arxiv.org/*'], data_collection: ['browsingActivity'] }],
    ['request', { origins: ['https://export.arxiv.org/*'], data_collection: ['browsingActivity'] }],
  ])
})

test('requires browsing activity consent even when arXiv host access persists', async () => {
  let granted = { origins: ['https://export.arxiv.org/*'], data_collection: ['browsingActivity'] }
  const history = createFirefoxRecentHistory({
    permissions: { getAll: async () => granted, contains: async () => true },
    storage: { local: { get: async () => ({}) } },
  })
  assert.equal(await history.hasMetadataPermission(), true)
  granted = { ...granted, data_collection: [] }
  assert.equal(await history.hasMetadataPermission(), false)
  delete granted.data_collection
  assert.equal(await history.hasMetadataPermission(), false)
})

test('can unsubscribe after Firefox invalidates the history event on revocation', () => {
  const listener = () => {}
  const event = {
    addListener() {},
    removeListener() { throw new Error('History access was revoked') },
  }
  const browser = { history: { onVisitRemoved: event } }
  const unsubscribe = createFirefoxRecentHistory(browser).subscribeRemovals(listener)
  assert.throws(unsubscribe, /History access was revoked/)
  delete browser.history
  assert.doesNotThrow(unsubscribe)
})

test('resolves missing arXiv titles and authors without replacing a history title', async () => {
  const originalFetch = globalThis.fetch
  const originalParser = globalThis.DOMParser
  const requests = []
  const node = value => ({ textContent: value })
  globalThis.fetch = async url => {
    requests.push(new URL(url))
    return { ok: true, async text() { return '<feed />' } }
  }
  globalThis.DOMParser = class {
    parseFromString() {
      return {
        querySelector() { return null },
        getElementsByTagNameNS(_namespace, tag) {
          if (tag !== 'entry') return []
          return [{
            getElementsByTagNameNS(_namespace, child) {
              if (child === 'id') return [node('https://arxiv.org/abs/2601.09999v2')]
              if (child === 'title') return [node('A resolved\n  paper title')]
              if (child === 'author') return [{ getElementsByTagNameNS() { return [node('Ada Author')] } }]
              return []
            },
          }]
        },
      }
    }
  }
  try {
    const entries = [
      { arxivId: '2601.09999', lastVisitedAt: now, lastVisitedUrl: 'https://arxiv.org/pdf/2601.09999' },
      { arxivId: '2601.09998', lastVisitedAt: now, lastVisitedUrl: 'https://arxiv.org/abs/2601.09998', title: 'History title' },
    ]
    const resolved = await resolveRecentMetadata(entries, signal)
    assert.equal(requests.length, 1)
    assert.equal(requests[0].searchParams.get('id_list'), '2601.09999')
    assert.equal(requests[0].searchParams.get('max_results'), '1')
    assert.equal(resolved.complete, true)
    assert.equal(resolved.entries[0].title, 'A resolved paper title')
    assert.deepEqual(resolved.entries[0].authors, ['Ada Author'])
    assert.equal(resolved.entries[1].title, 'History title')
    await resolveRecentMetadata(entries, signal)
    assert.equal(requests.length, 1)
  } finally {
    globalThis.fetch = originalFetch
    globalThis.DOMParser = originalParser
  }
})

test('partial arXiv responses leave missing IDs retryable', async () => {
  const originalFetch = globalThis.fetch
  const originalParser = globalThis.DOMParser
  const requested = []
  const node = value => ({ textContent: value })
  let entriesInResponse = ['2211.05102']
  let rateLimited = false
  globalThis.fetch = async url => {
    requested.push(new URL(url).searchParams.get('id_list'))
    if (rateLimited) return { ok: false, status: 429 }
    return { ok: true, async text() { return '<feed />' } }
  }
  globalThis.DOMParser = class {
    parseFromString() {
      return {
        querySelector() { return null },
        getElementsByTagNameNS(_namespace, tag) {
          if (tag !== 'entry') return []
          return entriesInResponse.map(id => ({
            getElementsByTagNameNS(_namespace, child) {
              if (child === 'id') return [node(`https://arxiv.org/abs/${id}v2`)]
              if (child === 'title') return [node(`Title for ${id}`)]
              return []
            },
          }))
        },
      }
    }
  }
  const entries = ['2211.05102', '2605.02834'].map(arxivId => ({
    arxivId, lastVisitedAt: now, lastVisitedUrl: `https://arxiv.org/abs/${arxivId}`,
  }))
  try {
    const first = await resolveRecentMetadata(entries, signal)
    assert.equal(first.complete, false)
    assert.deepEqual(first.entries.map(entry => entry.title), ['Title for 2211.05102', undefined])
    rateLimited = true
    const limited = await resolveRecentMetadata(entries, signal)
    assert.equal(limited.complete, false)
    assert.deepEqual(limited.entries.map(entry => entry.title), ['Title for 2211.05102', undefined])
    rateLimited = false
    entriesInResponse = ['2605.02834']
    const second = await resolveRecentMetadata(entries, signal)
    assert.equal(second.complete, true)
    assert.deepEqual(second.entries.map(entry => entry.title), ['Title for 2211.05102', 'Title for 2605.02834'])
    assert.deepEqual(requested, ['2211.05102,2605.02834', '2605.02834', '2605.02834'])
  } finally {
    globalThis.fetch = originalFetch
    globalThis.DOMParser = originalParser
  }
})
