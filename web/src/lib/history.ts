import type { Feed, Paper, Pool } from './papers.ts'
import { personalize } from './ranking.ts'

export function readLocal<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}

export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage can be disabled or full. Keep the current session usable.
  }
}

export function canonical(papers: Paper[], aliases: Record<string, string>) {
  const unique = new Map<string, Paper>()
  for (const paper of papers) {
    const id = aliases[paper.id] ?? paper.id
    unique.set(id, { ...paper, id, references: paper.references?.map(key => aliases[key] ?? key) })
  }
  return [...unique.values()]
}

type Choice = Pick<Paper, 'id' | 'bucket' | 'reason' | 'score'>
type History = Record<string, Choice[]>
const historyKey = 'research:editions'

export function loadEdition(feed: Feed, pool: Pool) {
  if (pool.editionId !== feed.editionId) throw new Error('Stale candidate data')
  const history = readLocal<History>(historyKey, {})
  const aliases = feed.aliases ?? {}
  const choices = history[pool.editionId]
  if (choices && choices.every(p => pool.papers[p.id])) {
    return choices.map(p => ({ ...pool.papers[p.id], ...p }))
  }
  const finished = canonical(Object.values(readLocal('research:finished', {})), aliases)
  const saved = readLocal<Paper[]>('research:v1:saved', [])
  const negatives = canonical(readLocal<Paper[]>('research:negative', []), aliases)
  const profile = canonical([...saved, ...finished], aliases).map(p => pool.papers[p.id] ?? p)
  const cutoff = Date.parse(pool.editionId) - pool.settings.historyDays * 86400000
  const prior = Object.entries(history).filter(([day]) => day < pool.editionId && Date.parse(day) >= cutoff)
  const excluded = prior.flatMap(([, rows]) => rows.map(p => aliases[p.id] ?? p.id))
  excluded.push(...finished.map(p => p.id), ...negatives.map(p => p.id))
  return personalize(pool, profile, negatives, excluded)
}

export function saveEdition(pool: Pool, items: Paper[]) {
  const history = readLocal<History>(historyKey, {})
  const cutoff = Date.parse(pool.editionId) - pool.settings.historyDays * 86400000
  for (const day of Object.keys(history)) {
    if (Date.parse(day) < cutoff) delete history[day]
  }
  history[pool.editionId] = items.map(({ id, bucket, reason, score }) => ({ id, bucket, reason, score }))
  writeLocal(historyKey, history)
}
