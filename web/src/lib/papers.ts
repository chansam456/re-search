import { parseArxivId } from './arxivId.ts'

export type Paper = {
  bucket?: Bucket
  venues?: Venue[]
  externalIds?: Record<string, string>
  evidence?: Evidence[]
  signals?: Partial<Record<Bucket, [number, number]>>
  curated?: number
  reason?: string
  embedding?: number[]
  embeddingModel?: string
  references?: string[]
  id: string,
  title: string,
  authors: string[],
  authorAffiliations?: string[][]
  url: string,
  pdfUrl?: string
  summary?: string
  publishedAt?: string
  categories?: string[]
  tags?: string[]
  score?: number
}

export type Feed = {
  editionId?: string
  candidateUrl?: string
  aliases?: Record<string, string>
  archives?: Record<string, string>
  sourceStatus?: Record<string, string>
  generatedAt: string,
  items: Paper[]
}

export type Bucket = 'scholar' | 'conference' | 'arxiv'
export type Venue = { name: string, year: number, track: string, presentation?: string, url: string }
type Evidence = {
  source: Bucket, method: string, seedPaperId?: string, seedTitle?: string, seedIds?: string[], seedUrl?: string
}
export type Pool = {
  editionId: string
  papers: Record<string, Paper>
  lists: Record<Bucket, string[]>
  settings: {
    weights: Record<Bucket, number[]>
    venues: string[]
    quota: number
    venueMinimum: number
    exploration: number
    negativePenalty: number
    historyDays: number
  }
}

export function paperLinks(paper: Paper) {
  const id = paper.externalIds?.arxiv
  const parsed = id && parseArxivId(id)
  const arxivUrl = parsed ? `https://arxiv.org/abs/${parsed.versionedId}` : null
  const primaryUrl = arxivUrl && (paper.bucket === 'scholar' || paper.venues?.some(venue => venue.name === 'NeurIPS'))
    ? arxivUrl : paper.url
  return { primaryUrl, arxivUrl: paper.bucket !== 'arxiv' && arxivUrl !== primaryUrl ? arxivUrl : null }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

export function numbers(value: unknown, length?: number): value is number[] {
  return Array.isArray(value) && (length === undefined || value.length === length) &&
    value.every(item => typeof item === 'number' && Number.isFinite(item))
}

export function isStringMap(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every(item => typeof item === 'string')
}

export function isDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

export function isEditionId(value: unknown): value is string {
  return isDate(value) && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(value).toISOString().slice(0, 10) === value
}

export function isBucket(value: unknown): value is Bucket {
  return value === 'scholar' || value === 'conference' || value === 'arxiv'
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

function optional(value: unknown, check: (value: unknown) => boolean) {
  return value === undefined || check(value)
}

function isVenue(value: unknown) {
  return isRecord(value) && typeof value.name === 'string' && Number.isInteger(value.year) &&
    typeof value.track === 'string' && isHttpUrl(value.url) &&
    optional(value.presentation, item => typeof item === 'string')
}

function isEvidence(value: unknown) {
  return isRecord(value) && isBucket(value.source) && typeof value.method === 'string' &&
    optional(value.seedIds, strings) && optional(value.seedUrl, isHttpUrl) &&
    [value.seedPaperId, value.seedTitle].every(item => optional(item, item => typeof item === 'string'))
}

export function isPaper(value: unknown): value is Paper {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && value.id.length > 0 && typeof value.title === 'string' &&
    strings(value.authors) && isHttpUrl(value.url) && optional(value.pdfUrl, isHttpUrl) &&
    optional(value.publishedAt, isDate) && optional(value.bucket, isBucket) &&
    optional(value.externalIds, isStringMap) && optional(value.embedding, numbers) &&
    optional(value.venues, item => Array.isArray(item) && item.every(isVenue)) &&
    optional(value.evidence, item => Array.isArray(item) && item.every(isEvidence)) &&
    optional(value.authorAffiliations, item => Array.isArray(item) && item.every(strings)) &&
    optional(value.signals, item => isRecord(item) &&
      Object.entries(item).every(([bucket, pair]) => isBucket(bucket) && numbers(pair, 2))) &&
    [value.summary, value.reason, value.embeddingModel].every(item => optional(item, item => typeof item === 'string')) &&
    [value.tags, value.categories, value.references].every(item => optional(item, strings)) &&
    [value.score, value.curated].every(item => optional(item, item => typeof item === 'number' && Number.isFinite(item)))
}

export function canonicalId(id: string, aliases: Record<string, string>) {
  return Object.hasOwn(aliases, id) ? aliases[id] : id
}
