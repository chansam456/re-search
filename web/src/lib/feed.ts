import { isCount, isDate, isEditionId, isPaper, isRecord, isStringMap, numbers, strings } from './papers.ts'
import type { Feed, Pool } from './papers.ts'
import { buckets } from './ranking.ts'

function resolveCandidate(base: URL, path: string) {
  const url = new URL(path, base)
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) ||
    url.pathname === base.pathname || /%(?:2e|2f|5c|25)/i.test(url.pathname) ||
    url.username || url.password || url.hash) {
    throw new Error('Candidate URL is outside the data directory')
  }
  return url
}

async function fetchJson(url: URL, signal: AbortSignal, request: typeof fetch): Promise<unknown> {
  signal.throwIfAborted()
  const response = await request(url, { signal, redirect: 'error', credentials: 'omit', cache: 'no-cache' })
  if (!response.ok || (response.url && new URL(response.url).origin !== url.origin)) {
    throw new Error('Could not load ' + url.pathname)
  }
  const data: unknown = await response.json()
  signal.throwIfAborted()
  return data
}

function hasValidPublicationId(value: unknown): boolean {
  return value === undefined || (typeof value === 'string' && value.trim().length > 0)
}

export async function loadFeed(baseUrl: URL, signal: AbortSignal, request = fetch): Promise<Feed> {
  const data = await fetchJson(new URL('feed.json', baseUrl), signal, request)
  if (!isRecord(data) || !isDate(data.generatedAt) || !Array.isArray(data.items) ||
    !data.items.every(isPaper) ||
    new Set(data.items.map(paper => paper.id)).size !== data.items.length || (data.editionId !== undefined && !isEditionId(data.editionId)) ||
    !hasValidPublicationId(data.publicationId) ||
    (data.candidateUrl !== undefined && (typeof data.candidateUrl !== 'string' || !data.candidateUrl.trim())) ||
    (data.aliases !== undefined && !isStringMap(data.aliases)) ||
    (data.archives !== undefined && !isStringMap(data.archives)) ||
    (data.sourceStatus !== undefined && !isStringMap(data.sourceStatus))) {
    throw new Error('Invalid feed data')
  }
  return data as Feed
}

function isPool(data: unknown): data is Pool {
  if (!isRecord(data) || !isEditionId(data.editionId) || !hasValidPublicationId(data.publicationId)) return false
  const { papers, lists, settings } = data
  if (!isRecord(papers) || !isRecord(lists) || !isRecord(settings)) return false
  const { weights, quota, venueMinimum, exploration, negativePenalty, historyDays } = settings
  return isRecord(weights) && strings(settings.venues) &&
    isCount(quota) && isCount(venueMinimum) && isCount(exploration) && exploration <= quota && isCount(historyDays) &&
    typeof negativePenalty === 'number' && Number.isFinite(negativePenalty) && negativePenalty >= 0 &&
    Object.entries(papers).every(([id, paper]) => isPaper(paper) && paper.id === id) &&
    buckets.every(bucket => {
      const ids = lists[bucket]
      return strings(ids) && ids.every(id => Object.hasOwn(papers, id)) && numbers(weights[bucket], 4)
    })
}

export async function loadCandidatePool(
  baseUrl: URL, feed: Feed, signal: AbortSignal, request = fetch,
): Promise<Pool | null> {
  if (!feed.candidateUrl) return null
  const data = await fetchJson(resolveCandidate(baseUrl, feed.candidateUrl), signal, request)
  if (!isPool(data)) throw new Error('Invalid candidate data')
  if (data.editionId !== feed.editionId) throw new Error('Stale candidate data')
  if (data.publicationId !== feed.publicationId) throw new Error('Stale candidate publication')
  return data
}
