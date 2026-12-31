import assert from 'node:assert/strict'
import { test } from 'node:test'
import { paperSourceUrl } from '../src/lib/papers.ts'
import { arxivPaperId } from '../src/lib/recentHistory.ts'

const neurips = {
  id: 'NeurIPS:example', title: 'Example paper', authors: ['Example Author'],
  url: 'https://proceedings.neurips.cc/paper/example', bucket: 'conference',
  venues: [{ name: 'NeurIPS', year: 2025, track: 'Main', url: 'https://proceedings.neurips.cc/paper/example' }],
}

test('verified NeurIPS arXiv ID becomes the source destination', () => {
  assert.equal(paperSourceUrl({ ...neurips, externalIds: { arxiv: '2505.20347' } }), 'https://arxiv.org/abs/2505.20347')
})

test('NeurIPS papers without a valid arXiv ID keep their proceedings destination', () => {
  for (const externalIds of [{}, { arxiv: 'not-an-id' }]) {
    assert.equal(paperSourceUrl({ ...neurips, externalIds }), neurips.url)
  }
})

test('Semantic Scholar papers with an arXiv ID use it as their source destination', () => {
  assert.equal(paperSourceUrl({ ...neurips, bucket: 'scholar', venues: [], externalIds: { arxiv: '2505.20347' } }),
    'https://arxiv.org/abs/2505.20347')
})

test('Semantic Scholar papers without a valid arXiv ID keep their source destination', () => {
  for (const externalIds of [{}, { arxiv: 'not-an-id' }]) {
    assert.equal(paperSourceUrl({ ...neurips, bucket: 'scholar', venues: [], externalIds }), neurips.url)
  }
})

test('CVPR and ICLR keep their conference source after an arXiv match', () => {
  for (const [name, url] of [['CVPR', 'https://cvpr.thecvf.com/virtual/2026/poster/1'], ['ICLR', 'https://openreview.net/forum?id=example']]) {
    const venues = [{ name, year: 2026, track: 'Main', url }]
    assert.equal(paperSourceUrl({ ...neurips, url, venues, externalIds: { arxiv: '2505.20347' } }), url)
  }
})

test('paper links and Recent agree on legacy arXiv IDs', () => {
  const arxiv = 'math.GT/0309136v2'
  const primaryUrl = paperSourceUrl({ ...neurips, externalIds: { arxiv } })
  assert.equal(primaryUrl, `https://arxiv.org/abs/${arxiv}`)
  assert.equal(arxivPaperId(primaryUrl), 'math.GT/0309136')

  const invalid = 'math../0309136v2'
  assert.equal(paperSourceUrl({ ...neurips, externalIds: { arxiv: invalid } }), neurips.url)
  assert.equal(arxivPaperId(`https://arxiv.org/abs/${invalid}`), undefined)
})
