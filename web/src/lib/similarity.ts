import type { Paper } from './papers.ts'

export function unitVector(paper: Paper) {
  if (!paper.embeddingModel || !paper.embedding?.length) return
  const norm = Math.sqrt(paper.embedding.reduce((sum, value) => sum + value * value, 0))
  if (norm > 0 && Number.isFinite(norm)) return paper.embedding.map(value => value / norm)
}

export function cosine(a: number[], b: number[]) {
  let score = 0
  for (let k = 0; k < a.length; k++) score += a[k] * b[k]
  return Math.max(-1, Math.min(1, score))
}
