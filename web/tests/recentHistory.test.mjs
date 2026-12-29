import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arxivPaperId, isRecentDays, loadRecentEntries } from '../src/lib/recentHistory.ts'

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
