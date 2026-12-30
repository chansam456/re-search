import { canonicalId } from './papers.ts'
import type { Feed, Paper, Pool } from './papers.ts'
import { personalize } from './ranking.ts'
import type { Choice, EditionHistory, ReadingSnapshot } from './readingState.ts'

export type EditionUpdate = { id: string; items: Paper[]; historyDays: number }

function cutoff(editionId: string, historyDays: number) {
  return Date.parse(editionId) - historyDays * 86400000
}

export function existingEdition(feed: Feed, pool: Pool, snapshot: ReadingSnapshot): Paper[] | undefined {
  const aliases = feed.aliases ?? {}
  const existing = snapshot.editions[pool.editionId]?.map(choice => ({ ...choice, id: canonicalId(choice.id, aliases) }))
  if (existing && new Set(existing.map(paper => paper.id)).size === existing.length &&
    existing.every(paper => Object.hasOwn(pool.papers, paper.id))) {
    return existing.map(choice => ({ ...pool.papers[choice.id], ...choice }))
  }
}

function venueCoverage(items: Paper[], pool: Pool) {
  const { venues, venueMinimum } = pool.settings
  return venues.reduce((total, venue) => total + Math.min(venueMinimum, items.filter(paper =>
    paper.bucket === 'conference' && paper.evidence?.some(evidence => evidence.method === venue)
  ).length), 0)
}

export function selectEdition(feed: Feed, pool: Pool, snapshot: ReadingSnapshot): Paper[] {
  if (pool.editionId !== feed.editionId) throw new Error('Stale candidate data')
  const existing = existingEdition(feed, pool, snapshot)
  const priorCoverage = existing ? venueCoverage(existing, pool) : 0
  if (existing && priorCoverage === pool.settings.venues.length * pool.settings.venueMinimum) return existing
  const { editionId: day } = pool
  const aliases = feed.aliases ?? {}
  const finished = Object.values(snapshot.finished)
  const profile = [...new Map([...snapshot.saved, ...finished].map(paper => [paper.id, paper])).values()]
  const start = cutoff(day, pool.settings.historyDays)
  const excluded = Object.entries(snapshot.editions)
    .filter(([date]) => date < day && Date.parse(date) >= start)
    .flatMap(([, choices]) => choices.map(choice => canonicalId(choice.id, aliases)))
  excluded.push(...finished.map(paper => paper.id), ...snapshot.negative.map(paper => paper.id))
  const ranked = personalize(pool, profile, snapshot.negative, excluded)
  if (existing && venueCoverage(ranked, pool) <= priorCoverage) return existing
  return ranked
}

export function recordEdition(history: EditionHistory, { id, items, historyDays }: EditionUpdate): EditionHistory {
  const start = cutoff(id, historyDays)
  const recent = Object.fromEntries(Object.entries(history).filter(([day]) => Date.parse(day) >= start))
  const choices: Choice[] = items.map(({ id, bucket, reason, score }) => ({ id, bucket, reason, score }))
  return { ...recent, [id]: choices }
}
