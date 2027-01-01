import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isEditionStale, sourceNotices } from '../src/lib/feedStatus.ts'

test('marks an edition overdue after the next scheduled refresh plus one day', () => {
  const stale = (edition, now) => isEditionStale(edition, Date.parse(now))
  assert.equal(stale('2026-12-24', '2026-12-29T14:16:59Z'), false)
  assert.equal(stale('2026-12-24', '2026-12-29T14:17:00Z'), true)
  assert.equal(stale('2026-12-28', '2027-01-01T14:16:59Z'), false)
  assert.equal(stale('2026-12-28', '2027-01-01T14:17:00Z'), true)
  assert.equal(stale('2026-12-31', '2027-01-01T14:17:00Z'), false)
  assert.equal(stale(undefined, '2027-01-01T14:17:00Z'), false)
})

test('reports source shortages and degraded sources using published picks and the edition quota', () => {
  const feed = {
    sourceStatus: { arxiv: 'cached', scholar: 'disabled', conference: 'ok' },
    items: [{ bucket: 'arxiv' }, { bucket: 'arxiv' }, { bucket: 'conference' }],
  }
  const notices = sourceNotices(feed, 2)
  assert.equal(notices.length, 2)
  assert.deepEqual(notices.find(({ bucket }) => bucket === 'arxiv'),
    { bucket: 'arxiv', issue: 'cached', shortage: undefined })
  assert.deepEqual(notices.find(({ bucket }) => bucket === 'conference'),
    { bucket: 'conference', issue: undefined, shortage: { count: 1, quota: 2 } })
  assert.deepEqual(sourceNotices({ items: feed.items }), [])
})
