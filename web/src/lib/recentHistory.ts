import { parseArxivId } from './arxivId.ts'

export const DEFAULT_RECENT_DAYS = 30
export const MAX_RECENT_DAYS = 365
export const DAY_MS = 24 * 60 * 60 * 1000

export type HistoryItem = { url?: string; title?: string; lastVisitTime?: number }
type HistoryQuery = { text: string; startTime: number; endTime: number; maxResults: number }

export type RecentHistory = {
  hasPermission(): Promise<boolean>
  requestPermission(): Promise<boolean>
  hasMetadataPermission(): Promise<boolean>
  requestMetadataPermission(): Promise<boolean>
  getDays(): Promise<number>
  search(query: HistoryQuery): Promise<HistoryItem[]>
  subscribe(onChange: () => void): () => void
  subscribeRemovals(onRemove: () => void): () => void
}

export type RecentEntry = {
  arxivId: string
  lastVisitedAt: number
  lastVisitedUrl: string
  title?: string
  authors?: string[]
}

const arxivMetadata = new Map<string, { title: string; authors: string[] }>()
const atomNamespace = 'http://www.w3.org/2005/Atom'
let nextRequestAt = 0

function waitForNextRequest(signal: AbortSignal) {
  const delay = Math.max(0, nextRequestAt - Date.now())
  if (!delay) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const timer = globalThis.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, delay)
    function onAbort() {
      globalThis.clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export async function resolveRecentMetadata(entries: RecentEntry[], signal: AbortSignal): Promise<{
  entries: RecentEntry[]
  complete: boolean
}> {
  const missing = [...new Set(entries.filter(entry => !entry.title && !arxivMetadata.has(entry.arxivId))
    .map(entry => entry.arxivId))]
  for (let offset = 0; offset < missing.length; offset += 100) {
    await waitForNextRequest(signal)
    signal.throwIfAborted()
    nextRequestAt = Date.now() + 3000
    const ids = missing.slice(offset, offset + 100)
    const url = new URL('https://export.arxiv.org/api/query')
    url.searchParams.set('id_list', ids.join(','))
    url.searchParams.set('max_results', String(ids.length))
    let document: Document
    try {
      const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' })
      if (!response.ok) break
      document = new DOMParser().parseFromString(await response.text(), 'application/xml')
      if (document.querySelector('parsererror')) break
    } catch {
      signal.throwIfAborted()
      break
    }
    for (const item of document.getElementsByTagNameNS(atomNamespace, 'entry')) {
      const idUrl = item.getElementsByTagNameNS(atomNamespace, 'id')[0]?.textContent?.trim()
      const id = idUrl && arxivPaperId(idUrl)
      const title = item.getElementsByTagNameNS(atomNamespace, 'title')[0]?.textContent?.replace(/\s+/g, ' ').trim()
      if (!id || !ids.includes(id) || !title) continue
      const authors = [...item.getElementsByTagNameNS(atomNamespace, 'author')]
        .map(author => author.getElementsByTagNameNS(atomNamespace, 'name')[0]?.textContent?.trim())
        .filter((name): name is string => Boolean(name))
      arxivMetadata.set(id, { title, authors })
    }
  }
  signal.throwIfAborted()
  const resolved = entries.map(entry => {
    const found = arxivMetadata.get(entry.arxivId)
    return !entry.title && found ? { ...entry, title: found.title, authors: found.authors } : entry
  })
  return { entries: resolved, complete: resolved.every(entry => Boolean(entry.title)) }
}

export function isRecentDays(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_RECENT_DAYS
}

function arxivPaper(value: string) {
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        !['arxiv.org', 'www.arxiv.org'].includes(url.hostname)) return
    const path = /^\/(abs|pdf|html)\/(.+)$/.exec(url.pathname)
    if (!path) return
    const [, format, rawId] = path
    const id = parseArxivId(format === 'pdf' ? rawId.replace(/\.pdf$/i, '') : rawId)?.id
    if (id) return { id, format }
  } catch {
    return
  }
}

export function arxivPaperId(url: string): string | undefined {
  return arxivPaper(url)?.id
}

function displayTitle(rawTitle: string | undefined, url: string, id: string) {
  const title = rawTitle?.trim()
  if (!title || title === url || title.toLowerCase().startsWith(id.toLowerCase()) ||
      /^(?:https?:\/\/|arxiv(?::|\.org)?$|pdf$)|\.pdf$/i.test(title)) return
  return title.replace(/^\[\S+\]\s+/, '')
}

export async function loadRecentEntries(
  history: Pick<RecentHistory, 'search'>,
  days: number,
  now: number,
  signal: AbortSignal,
): Promise<RecentEntry[]> {
  const startTime = now - days * DAY_MS
  let query = { text: 'arxiv.org', startTime, endTime: now, maxResults: 500 }
  signal.throwIfAborted()
  let items = await history.search(query)
  while (items.length >= query.maxResults) {
    signal.throwIfAborted()
    query = { ...query, maxResults: query.maxResults * 2 }
    items = await history.search(query)
  }
  signal.throwIfAborted()

  const papers = new Map<string, { entry: RecentEntry; titleRank: number; titleTime: number }>()
  for (const { url, title, lastVisitTime } of items) {
    if (!url || lastVisitTime === undefined || !Number.isFinite(lastVisitTime) ||
        lastVisitTime <= startTime || lastVisitTime > now) continue
    const paper = arxivPaper(url)
    if (!paper) continue
    const { id, format } = paper
    let row = papers.get(id)
    if (!row) {
      row = { entry: { arxivId: id, lastVisitedAt: lastVisitTime, lastVisitedUrl: url }, titleRank: 0, titleTime: 0 }
      papers.set(id, row)
    }
    const { entry } = row
    if (lastVisitTime > entry.lastVisitedAt ||
        (lastVisitTime === entry.lastVisitedAt && url < entry.lastVisitedUrl)) {
      entry.lastVisitedAt = lastVisitTime
      entry.lastVisitedUrl = url
    }
    const name = displayTitle(title, url, id)
    const rank = format === 'abs' ? 2 : 1
    if (name && (rank > row.titleRank || (rank === row.titleRank && lastVisitTime > row.titleTime))) {
      entry.title = name
      row.titleRank = rank
      row.titleTime = lastVisitTime
    }
  }

  return [...papers.values()].map(({ entry }) => entry).sort((a, b) =>
    b.lastVisitedAt - a.lastVisitedAt || a.arxivId.localeCompare(b.arxivId))
}
