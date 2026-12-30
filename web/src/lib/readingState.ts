import { recordEdition, selectEdition } from './history.ts'
import { seasons } from './reading-tree/leaves.js'
import type { Season } from './reading-tree/leaves.js'
import { canonicalId, isBucket, isEditionId, isPaper, isRecord } from './papers.ts'
import type { Feed, Paper, Pool } from './papers.ts'

export const readingStorageKey = 'research:reading:v1'

export type Choice = Pick<Paper, 'id' | 'bucket' | 'reason' | 'score'>
export type EditionHistory = Record<string, Choice[]>

export type ReadingSnapshot = {
  version: 1
  saved: Paper[]
  finished: Record<string, Paper>
  negative: Paper[]
  editions: EditionHistory
  theme: 'light' | 'dark'
  season: Season
}

export type ReadingAction =
  | { type: 'set-saved' | 'set-read' | 'set-dismissed'; paper: Paper; value: boolean }
  | { type: 'set-theme'; value: ReadingSnapshot['theme'] }
  | { type: 'set-season'; value: Season }
  | { type: 'open-publication'; feed: Feed; pool: Pool | null }
  | { type: 'reset-reading' }
  | { type: 'replace'; snapshot: ReadingSnapshot; confirmed?: boolean }

export type ReadingStore = {
  load(): Promise<ReadingSnapshot>
  dispatch(action: ReadingAction): Promise<ReadingSnapshot>
  subscribe(listener: (snapshot: ReadingSnapshot) => void): () => void
}

function isChoice(value: unknown): value is Choice {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0 &&
    (value.bucket === undefined || isBucket(value.bucket)) &&
    (value.reason === undefined || typeof value.reason === 'string') &&
    (value.score === undefined || (typeof value.score === 'number' && Number.isFinite(value.score)))
}

function isPaperList(value: unknown): value is Paper[] {
  return Array.isArray(value) && value.every(isPaper) &&
    new Set(value.map(paper => paper.id)).size === value.length
}

export const readingFields = {
  saved: isPaperList,
  finished: (value: unknown): value is Record<string, Paper> => isRecord(value) &&
    Object.entries(value).every(([id, paper]) => isPaper(paper) && paper.id === id),
  negative: isPaperList,
  editions: (value: unknown): value is EditionHistory => isRecord(value) &&
    Object.entries(value).every(([date, choices]) => isEditionId(date) && Array.isArray(choices) &&
      choices.every(isChoice) && new Set(choices.map(choice => choice.id)).size === choices.length),
  theme: (value: unknown): value is ReadingSnapshot['theme'] => value === 'light' || value === 'dark',
  season: (value: unknown): value is Season => seasons.some(season => season === value),
}

export function hydrateReadingSnapshot(fields: Record<string, unknown>): ReadingSnapshot {
  const { saved, finished, negative, editions, theme, season } = fields
  return {
    version: 1,
    saved: readingFields.saved(saved) ? saved : [],
    finished: readingFields.finished(finished) ? finished : {},
    negative: readingFields.negative(negative) ? negative : [],
    editions: readingFields.editions(editions) ? editions : {},
    theme: readingFields.theme(theme) ? theme : 'dark',
    season: readingFields.season(season) ? season : 'Fall',
  }
}

function canonical(papers: Paper[], aliases: Record<string, string>) {
  const unique = new Map<string, Paper>()
  for (const paper of papers) {
    const id = canonicalId(paper.id, aliases)
    unique.set(id, { ...paper, id, references: paper.references?.map(key => canonicalId(key, aliases)) })
  }
  return [...unique.values()]
}

function mergePaper(stored: Paper, fresh: Paper): Paper {
  return {
    ...stored,
    ...fresh,
    id: stored.id,
    authors: fresh.authors.length ? fresh.authors : stored.authors,
    references: fresh.references ?? stored.references,
    embedding: fresh.embedding ?? stored.embedding,
    embeddingModel: fresh.embedding ? fresh.embeddingModel : stored.embeddingModel,
  }
}

export function publishedPaperResolver(feed: Feed, pool: Pool | null): (paper: Paper) => Paper {
  const current = new Map(Object.values(pool?.papers ?? {}).map(paper => [paper.id, paper] as const))
  for (const item of feed.items) {
    const candidate = current.get(item.id)
    current.set(item.id, candidate ? mergePaper(candidate, item) : item)
  }
  const aliases = feed.aliases ?? {}
  return paper => {
    const fresh = current.get(canonicalId(paper.id, aliases))
    return fresh ? mergePaper(paper, fresh) : paper
  }
}

export function refreshReadingPapers(
  snapshot: ReadingSnapshot, feed: Feed, pool: Pool | null,
): ReadingSnapshot {
  const aliases = feed.aliases ?? {}
  const resolve = publishedPaperResolver(feed, pool)
  function refresh(paper: Paper) {
    const fresh = resolve(paper)
    return fresh === paper ? paper : {
      ...fresh,
      references: fresh.references?.map(id => canonicalId(id, aliases)),
    }
  }
  return {
    ...snapshot,
    saved: canonical(snapshot.saved, aliases).map(refresh),
    finished: Object.fromEntries(canonical(Object.values(snapshot.finished), aliases)
      .map(paper => [paper.id, refresh(paper)])),
    negative: canonical(snapshot.negative, aliases),
  }
}

function setMembership(papers: Paper[], paper: Paper, value: boolean) {
  if (papers.some(item => item.id === paper.id) === value) return papers
  return value ? [...papers, paper] : papers.filter(item => item.id !== paper.id)
}

export class ReadingReplacementRequired extends Error {
  constructor() {
    super('Confirm before replacing existing reading data.')
  }
}

function hasReadingData(snapshot: ReadingSnapshot) {
  return snapshot.saved.length > 0 || snapshot.negative.length > 0 ||
    Object.keys(snapshot.finished).length > 0 || Object.keys(snapshot.editions).length > 0 ||
    snapshot.theme !== 'dark' || snapshot.season !== 'Fall'
}

export function applyReadingAction(snapshot: ReadingSnapshot, action: ReadingAction): ReadingSnapshot {
  switch (action.type) {
    case 'set-saved': {
      const saved = setMembership(snapshot.saved, action.paper, action.value)
      return saved === snapshot.saved ? snapshot : { ...snapshot, saved }
    }
    case 'set-dismissed': {
      const negative = setMembership(snapshot.negative, action.paper, action.value)
      return negative === snapshot.negative ? snapshot : { ...snapshot, negative }
    }
    case 'set-read': {
      const { paper, value } = action
      if (Object.hasOwn(snapshot.finished, paper.id) === value) return snapshot
      if (value) return { ...snapshot, finished: { ...snapshot.finished, [paper.id]: paper } }
      const finished = { ...snapshot.finished }
      delete finished[paper.id]
      return { ...snapshot, finished }
    }
    case 'set-theme':
      return snapshot.theme === action.value ? snapshot : { ...snapshot, theme: action.value }
    case 'set-season':
      return snapshot.season === action.value ? snapshot : { ...snapshot, season: action.value }
    case 'open-publication': {
      const { feed, pool } = action
      const next = refreshReadingPapers(snapshot, feed, pool)
      if (!pool) return next
      const items = selectEdition(feed, pool, next)
      return {
        ...next,
        editions: recordEdition(next.editions, { id: pool.editionId, historyDays: pool.settings.historyDays, items }),
      }
    }
    case 'reset-reading':
      return { ...snapshot, saved: [], finished: {}, negative: [], editions: {} }
    case 'replace':
      if (!action.confirmed && hasReadingData(snapshot)) throw new ReadingReplacementRequired()
      return action.snapshot
  }
}
