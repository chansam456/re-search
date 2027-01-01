import type { Feed } from './papers.ts'
import { buckets } from './ranking.ts'

const day = 24 * 60 * 60 * 1000

export function isEditionStale(editionId: Feed['editionId'], now: number): boolean {
  if (!editionId) return false
  // Allow a day for the Monday and Thursday 14:17 UTC refreshes to arrive.
  const cutoff = now - day
  const scheduled = new Date(cutoff)
  scheduled.setUTCHours(14, 17, 0, 0)
  while (scheduled.getTime() > cutoff || ![1, 4].includes(scheduled.getUTCDay())) {
    scheduled.setUTCDate(scheduled.getUTCDate() - 1)
  }
  return editionId < scheduled.toISOString().slice(0, 10)
}

export function sourceNotices(feed: Feed, quota = 10) {
  if (!feed.sourceStatus) return []
  return buckets.flatMap(bucket => {
    const status = feed.sourceStatus?.[bucket]
    if (!status || status === 'disabled') return []
    const count = feed.items.filter(paper => paper.bucket === bucket).length
    const shortage = count < quota ? { count, quota } : undefined
    const issue = status === 'cached' || status === 'partial' || status === 'failed' ? status : undefined
    return shortage || issue ? [{ bucket, shortage, issue } as const] : []
  })
}

export const sourceIssueDescriptions = {
  cached: 'Using cached papers.',
  partial: 'Some source requests failed.',
  failed: 'The source could not be refreshed.',
}
