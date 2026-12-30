import assert from 'node:assert/strict'
import { test } from 'node:test'
import { paperLinks } from '../src/lib/papers.ts'
import { arxivPaperId } from '../src/lib/recentHistory.ts'

const neurips = {
  id: 'NeurIPS:example', title: 'Example paper', authors: ['Example Author'],
  url: 'https://proceedings.neurips.cc/paper/example', bucket: 'conference',
  venues: [{ name: 'NeurIPS', year: 2025, track: 'Main', url: 'https://proceedings.neurips.cc/paper/example' }],
}

test('verified NeurIPS arXiv ID becomes the sole paper destination', () => {
  assert.deepEqual(paperLinks({ ...neurips, externalIds: { arxiv: '2505.20347' } }), {
    primaryUrl: 'https://arxiv.org/abs/2505.20347', arxivUrl: null,
  })
})

test('NeurIPS papers without a valid arXiv ID keep their proceedings destination', () => {
  for (const externalIds of [{}, { arxiv: 'not-an-id' }]) {
    assert.deepEqual(paperLinks({ ...neurips, externalIds }), {
      primaryUrl: neurips.url, arxivUrl: null,
    })
  }
})

test('Semantic Scholar papers with an arXiv ID use it as their sole destination', () => {
  assert.deepEqual(paperLinks({ ...neurips, bucket: 'scholar', venues: [], externalIds: { arxiv: '2505.20347' } }), {
    primaryUrl: 'https://arxiv.org/abs/2505.20347', arxivUrl: null,
  })
})

test('Semantic Scholar papers without a valid arXiv ID keep their source destination', () => {
  for (const externalIds of [{}, { arxiv: 'not-an-id' }]) {
    assert.deepEqual(paperLinks({ ...neurips, bucket: 'scholar', venues: [], externalIds }), {
      primaryUrl: neurips.url, arxivUrl: null,
    })
  }
})

test('other conference sources retain a separate arXiv link', () => {
  assert.deepEqual(paperLinks({ ...neurips, venues: [], externalIds: { arxiv: '2505.20347' } }), {
    primaryUrl: neurips.url, arxivUrl: 'https://arxiv.org/abs/2505.20347',
  })
})

test('paper links and Recent agree on legacy arXiv IDs', () => {
  const arxiv = 'math.GT/0309136v2'
  const { primaryUrl } = paperLinks({ ...neurips, externalIds: { arxiv } })
  assert.equal(primaryUrl, `https://arxiv.org/abs/${arxiv}`)
  assert.equal(arxivPaperId(primaryUrl), 'math.GT/0309136')

  const invalid = 'math../0309136v2'
  assert.equal(paperLinks({ ...neurips, externalIds: { arxiv: invalid } }).primaryUrl, neurips.url)
  assert.equal(arxivPaperId(`https://arxiv.org/abs/${invalid}`), undefined)
})
