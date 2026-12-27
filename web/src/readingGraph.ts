import type { Paper } from './lib/papers'
import { unitVector, cosine } from './lib/similarity.ts'

type Edge = { from: number, to: number, citation: boolean, score?: number }

export function readingGraph(papers: Paper[]) {
  const vectors = papers.map(unitVector)
  const edges: Edge[] = []
  const candidates = []
  const indices = new Map(papers.map((paper, index) => [paper.id, index]))
  const scores = papers.map(() => new Map<number, number>())
  const citations = new Set<string>()
  function addCitation(from: number, to: number) {
    const key = from + ':' + to
    if (from === to || citations.has(key)) return
    citations.add(key)
    edges.push({ from, to, citation: true })
  }
  for (const [from, paper] of papers.entries()) {
    for (const id of new Set(paper.references)) {
      const to = indices.get(id)
      if (to !== undefined) addCitation(from, to)
    }
    for (const evidence of paper.evidence ?? []) {
      if (!evidence.seedPaperId) continue
      const seed = indices.get(evidence.seedPaperId)
      if (seed === undefined) continue
      if (evidence.method === 'reference') addCitation(seed, from)
      if (evidence.method === 'followup') addCitation(from, seed)
    }
    const a = vectors[from]
    if (!a) continue
    for (let to = from + 1; to < papers.length; to++) {
      const b = vectors[to]
      if (!b || a.length !== b.length || paper.embeddingModel !== papers[to].embeddingModel) continue
      const score = cosine(a, b)
      scores[from].set(to, score)
      scores[to].set(from, score)
      const threshold = paper.embeddingModel === 'allenai/specter2' ? .65 : .35
      if (score >= threshold) candidates.push({ from, to, score })
    }
  }
  const degree = papers.map(() => 0)
  for (const { from, to, score } of candidates.sort((a, b) => b.score - a.score)) {
    if (degree[from] >= 2 || degree[to] >= 2) continue
    edges.push({ from, to, citation: false, score })
    degree[from]++
    degree[to]++
  }
  const neighbors = papers.map(() => new Set<number>())
  for (const { from, to } of edges) {
    neighbors[from].add(to)
    neighbors[to].add(from)
  }
  const radii = neighbors.map(set => 2.4 + Math.min(2.6, Math.sqrt(set.size) * .85))
  return { edges, scores, radii, ...layout(scores, edges) }
}

function layout(scores: Map<number, number>[], edges: Edge[]) {
  const width = Math.min(580, Math.max(320, Math.sqrt(scores.length) * 120))
  const height = Math.max(170, Math.ceil(scores.length * 5600 / width))
  // A deterministic spiral keeps positions stable on reload.
  const positions = scores.map((_, i) => {
    const radius = Math.sqrt(i / scores.length) * .4
    return {
      x: width * (.5 + radius * Math.cos(i * 2.4)),
      y: height * (.5 + radius * Math.sin(i * 2.4)),
    }
  })

  function separate(i: number, j: number, target: number, strength: number) {
    const a = positions[i]
    const b = positions[j]
    const dx = a.x - b.x
    const dy = a.y - b.y
    const distance = Math.max(.001, Math.hypot(dx, dy))
    const push = (target - distance) * strength / distance
    a.x += dx * push
    a.y += dy * push
    b.x -= dx * push
    b.y -= dy * push
  }

  // Shorter springs pull close semantic neighbors together. Nearby nodes repel.
  for (let step = 0; step < 80; step++) {
    for (const { from, to, score } of edges) {
      if (score !== undefined) separate(from, to, 42 + (1 - score) * 46, .16)
    }
    for (const [i, a] of positions.entries()) {
      for (let j = 0; j < i; j++) {
        const b = positions[j]
        const squared = (a.x - b.x) ** 2 + (a.y - b.y) ** 2
        const spacing = 120 - 60 * Math.max(0, scores[i].get(j) ?? 0)
        if (squared < spacing ** 2) separate(i, j, spacing, squared < 40 ** 2 ? .25 : .025)
      }
      a.x = Math.max(22, Math.min(width - 22, a.x))
      a.y = Math.max(22, Math.min(height - 22, a.y))
    }
  }
  return { positions, width, height }
}
