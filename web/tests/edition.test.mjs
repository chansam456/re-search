import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recordEdition, selectEdition } from '../src/lib/history.ts'
import { personalize, buckets } from '../src/lib/ranking.ts'
import { applyReadingAction, hydrateReadingSnapshot, refreshReadingPapers } from '../src/lib/readingState.ts'

const paper = (id, extra = {}) => ({ id, title: id, authors: [], url: 'https://example.org/' + id, ...extra })

function fixture() {
  const editionId = '2026-12-24'
  const lists = Object.fromEntries(buckets.map(bucket => [bucket, [0, 1, 2, 3].map(i => bucket + i)]))
  const papers = Object.fromEntries(buckets.flatMap(bucket => lists[bucket].map((id, i) => [id, paper(id, {
    embedding: i % 2 ? [0, 1] : [1, 0], embeddingModel: 'test',
    evidence: [{ source: bucket, method: 'recommendation' }],
  })])))
  return {
    feed: { editionId, items: [], aliases: { oldSaved: 'scholar0', oldRead: 'conference0', oldDismissed: 'arxiv0', oldChoice: 'scholar1' } },
    pool: {
      editionId, lists, papers,
      settings: {
        quota: 1, venueMinimum: 0, exploration: 0, historyDays: 7, venues: [],
        weights: Object.fromEntries(buckets.map(bucket => [bucket, [.5, .3, .05, .15]])),
        negativePenalty: .15,
      },
    },
  }
}

test('ranks with hydrated signals and canonical exclusions within the history window', () => {
  const { feed, pool } = fixture()
  pool.lists.arxiv = ['arxiv0', 'arxiv1']
  const reading = hydrateReadingSnapshot({
    saved: [paper('oldSaved')],
    finished: { oldRead: paper('oldRead') },
    negative: [paper('oldDismissed', { embedding: [1, 0], embeddingModel: 'test' })],
    editions: { '2026-12-17': [{ id: 'oldChoice' }], '2026-12-16': [{ id: 'arxiv1' }] },
  })
  const refreshed = refreshReadingPapers(reading, feed, pool)
  const picks = selectEdition(feed, pool, refreshed)
  const expected = personalize(pool, [pool.papers.scholar0, pool.papers.conference0],
    refreshed.negative, ['scholar1', 'conference0', 'arxiv0'])
  const describe = list => list.map(({ id, bucket, reason, score }) => ({ id, bucket, reason, score }))
  assert.deepEqual(describe(picks), describe(expected))
  assert.ok(picks.some(paper => paper.id === 'arxiv1'))
  const editions = recordEdition(reading.editions, { id: pool.editionId, items: picks, historyDays: 7 })
  assert.deepEqual(editions[pool.editionId], describe(picks))
  assert.ok(Object.hasOwn(editions, '2026-12-17'))
  assert.ok(!Object.hasOwn(editions, '2026-12-16'))
  assert.ok(Object.hasOwn(reading.editions, '2026-12-16'))
})

test('reuses ordered choices across reloads and aliases, then reranks missing or collapsed choices', () => {
  const { feed, pool } = fixture()
  const ordered = [
    { id: 'arxiv1', bucket: 'arxiv', reason: 'Retained reason', score: .7 },
    { id: 'oldChoice', bucket: 'scholar', score: .4 },
  ]
  const reading = hydrateReadingSnapshot({
    finished: { arxiv1: pool.papers.arxiv1 },
    editions: { [pool.editionId]: ordered },
  })
  const selected = selectEdition(feed, pool, reading)
  assert.deepEqual(selected.map(paper => paper.id), ['arxiv1', 'scholar1'])
  assert.equal(selected[0].reason, ordered[0].reason)
  assert.equal(selected[1].score, ordered[1].score)

  for (const id of ['gone', 'scholar1']) {
    reading.editions[pool.editionId] = [...ordered, { id }]
    assert.deepEqual(selectEdition(feed, pool, reading), personalize(pool, [pool.papers.arxiv1], [], ['arxiv1']))
  }
})

test('repairs venue coverage after a same-edition refresh and preserves reading history', () => {
  const { feed, pool } = fixture()
  feed.publicationId = pool.publicationId = 'first'
  const venues = ['NeurIPS', 'ICML', 'ICLR', 'CVPR']
  Object.assign(pool.settings, { quota: 4, venueMinimum: 1, venues })
  for (const id of pool.lists.conference) pool.papers[id].evidence[0].method = 'NeurIPS'
  const history = { '2026-12-23': [{ id: 'prior' }] }
  const reading = hydrateReadingSnapshot({
    saved: [paper('saved')], finished: { read: paper('read') }, negative: [paper('dismissed')],
    editions: { ...history, [feed.editionId]: [{ id: 'conference0', bucket: 'conference' }] },
  })
  assert.deepEqual(selectEdition(feed, pool, reading).map(item => item.id), ['conference0'])
  for (const [index, venue] of venues.entries()) {
    pool.papers[pool.lists.conference[index]].evidence[0].method = venue
  }
  const nextFeed = { ...feed, publicationId: 'second' }
  const nextPool = { ...pool, publicationId: 'second' }
  const refreshed = applyReadingAction(reading, { type: 'open-publication', feed: nextFeed, pool: nextPool })
  const picks = selectEdition(nextFeed, nextPool, refreshed)
  assert.deepEqual(picks.filter(item => item.bucket === 'conference')
    .map(item => item.evidence[0].method), venues)
  assert.deepEqual(picks.map(item => item.id), refreshed.editions[feed.editionId].map(item => item.id))
  for (const field of ['saved', 'finished', 'negative']) {
    assert.equal(JSON.stringify(refreshed[field]), JSON.stringify(reading[field]))
  }
  assert.deepEqual(refreshed.editions['2026-12-23'], history['2026-12-23'])
})

test('refreshes canonical reading metadata and preserves absent papers and graph signals', () => {
  const old = paper('old', {
    embedding: [0, 1], embeddingModel: 'test', references: ['oldRef'], title: 'Old title',
    authors: ['Stored author'], publishedAt: '2026-12-24', tags: ['Stored topic'],
  })
  const absent = paper('absent')
  const reading = hydrateReadingSnapshot({ saved: [old, absent], finished: { old } })
  const refreshed = refreshReadingPapers(reading, {
    aliases: { old: 'current', oldRef: 'ref' }, items: [paper('current', { title: 'Fresh title' })],
  }, null)
  for (const item of [refreshed.saved[0], refreshed.finished.current]) {
    assert.equal(item.title, 'Fresh title')
    assert.deepEqual(item.references, ['ref'])
    assert.deepEqual(item.embedding, old.embedding)
    assert.equal(item.embeddingModel, old.embeddingModel)
    assert.deepEqual(item.authors, ['Stored author'])
    assert.equal(item.publishedAt, '2026-12-24')
    assert.deepEqual(item.tags, ['Stored topic'])
  }
  assert.deepEqual(JSON.parse(JSON.stringify(refreshed.saved[1])), absent)
  assert.equal(reading.saved[0].id, 'old')
})

test('published feed metadata wins for saved and read papers without changing dismissed ranking data', () => {
  const { feed, pool } = fixture()
  const stored = paper('arxiv0', {
    title: 'Stored title', authors: ['Stored Author'], embedding: [0, 1], embeddingModel: 'test',
  })
  const reading = hydrateReadingSnapshot({
    saved: [stored], finished: { arxiv0: stored }, negative: [stored],
  })
  feed.items = [paper('arxiv0', { title: 'Feed title' })]
  pool.papers.arxiv0 = { ...pool.papers.arxiv0, title: 'Pool title' }

  const updated = applyReadingAction(reading, { type: 'open-publication', feed, pool })
  assert.equal(updated.saved[0].title, 'Feed title')
  assert.equal(updated.finished.arxiv0.title, 'Feed title')
  assert.deepEqual(updated.saved[0].authors, ['Stored Author'])
  assert.equal(updated.negative[0].title, 'Stored title')
  assert.deepEqual(updated.negative[0].embedding, [0, 1])
})
