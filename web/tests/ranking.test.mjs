import { test } from 'node:test'
import assert from 'node:assert/strict'
import { personalize, buckets } from '../src/lib/ranking.ts'
import { loadEdition, saveEdition, canonical } from '../src/lib/history.ts'

function fixture() {
  const venues = ['CVPR','ICML','ICLR','NeurIPS']
  const pool = {
    editionId: '2026-12-24', papers: {}, lists: {},
    settings: {
      quota: 10, venueMinimum: 2, venues, exploration: 2, historyDays: 90, negativePenalty: .15,
      weights: Object.fromEntries(buckets.map(b => [b, [.5, .3, .05, .15]])),
    },
  }
  for (const source of buckets) {
    pool.lists[source] = []
    for (let i = 0; i < 14; i++) {
      const id = source + i
      const method = source === 'conference' ? venues[i % 4] :
        ['bridge', 'reference', 'followup'][i] ?? 'recommendation'
      pool.papers[id] = { id, title: id, authors: [], evidence: [{source, method, seedIds:['a','b']}],
        embeddingModel: 'test', embedding: i % 2 ? [1,0] : [0,1] }
      pool.lists[source].push(id)
    }
  }
  return pool
}

test('30 unique picks, conference minima, discovery methods and shortage', () => {
  const pool = fixture()
  const picks = personalize(pool)
  assert.equal(new Set(picks.map(p => p.id)).size, 30)
  for (const name of pool.settings.venues) assert.ok(picks.filter(p => p.evidence[0].method === name).length >= 2)
  assert.equal(picks.filter(p => p.bucket === 'scholar' && p.evidence[0].method === 'recommendation').length, 7)
  pool.lists.arxiv.length = 6
  assert.equal(personalize(pool).length, 26)
})

test('preserve a scarce shared paper and honor profile and exclusions', () => {
  const pool = fixture()
  pool.lists.arxiv = ['scholar0', ...pool.lists.arxiv.slice(0, 9)]
  const picks = personalize(pool)
  assert.equal(picks.length, 30)
  assert.equal(picks.find(p => p.id === 'scholar0').bucket, 'arxiv')
  assert.notDeepEqual(personalize(pool, [pool.papers.scholar0]), personalize(pool, [pool.papers.scholar1]))
  assert.ok(!personalize(pool, [], [], ['arxiv2']).some(p => p.id === 'arxiv2'))
})

test('freeze order and preserve aliases across editions', () => {
  const pool = fixture()
  const store = new Map()
  globalThis.localStorage = { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) }
  const first = loadEdition(pool, pool)
  saveEdition(pool, first)
  store.set('research:finished',JSON.stringify({[first[0].id]:first[0]}))
  assert.deepEqual(loadEdition(pool, pool).map(p => p.id), first.map(p => p.id))
  assert.throws(() => loadEdition({editionId:'other'},pool))
  assert.equal(canonical([{id:'a'}, {id:'b'}], {b:'a'}).length,1)
  pool.editionId = '2026-12-28'
  assert.equal(loadEdition(pool,pool).length,12)
})

test('explicit negatives lower the score of similar papers and storage may be disabled', () => {
  const pool = fixture()
  const negative = pool.papers.scholar0
  const ranked = personalize(pool, [], [negative])
  assert.ok(ranked[0].score < personalize(pool)[0].score)
  globalThis.localStorage = {
    getItem() { throw new Error('disabled') },
    setItem() { throw new Error('disabled') },
  }
  const items = loadEdition(pool, pool)
  assert.equal(items.length,30)
  saveEdition(pool,items)
})

test('graph evidence points from citing paper to cited paper exactly once', async () => {
  const {readingGraph} = await import('../src/readingGraph.ts')
  const seed = {id:'seed',references:['foundation']}
  const foundation = {id:'foundation',evidence:[{method:'reference',seedPaperId:'seed'}]}
  const recent = {id:'recent',evidence:[{method:'followup',seedPaperId:'seed'}]}
  assert.deepEqual(readingGraph([seed,foundation,recent]).edges, [
    {from:0,to:1,citation:true}, {from:2,to:0,citation:true},
  ])
})
