export const DEFAULT_RECENT_DAYS = 30
export const MAX_RECENT_DAYS = 365
export const DAY_MS = 24 * 60 * 60 * 1000

export type HistoryItem = { url?: string; title?: string; lastVisitTime?: number }
type HistoryQuery = { text: string; startTime: number; endTime: number; maxResults: number }

export type RecentHistory = {
  hasPermission(): Promise<boolean>
  requestPermission(): Promise<boolean>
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
}

export function isRecentDays(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_RECENT_DAYS
}

const paperId = /^(\d{4}\.\d{4,5}|[a-z]+(?:-[a-z]+)*(?:\.[a-z]{2})?\/\d{7})(?:v\d+)?$/i

function arxivPaper(value: string) {
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        !['arxiv.org', 'www.arxiv.org'].includes(url.hostname)) return
    const path = /^\/(abs|pdf|html)\/(.+)$/.exec(url.pathname)
    if (!path) return
    const [, format, rawId] = path
    const id = paperId.exec(format === 'pdf' ? rawId.replace(/\.pdf$/i, '') : rawId)?.[1]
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
