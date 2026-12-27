import type { Bucket, Paper, Pool } from './papers.ts'
import { cosine, unitVector } from './similarity.ts'

export const buckets: Bucket[] = ['scholar', 'conference', 'arxiv']
type Slot = { bucket: Bucket, method: string, ids: string[] }

// Augmenting paths let a multi-source paper move to a scarce slot.
function capacity(slots: Slot[], used: Set<string>) {
  const owner = new Map<string, Slot>()
  function place(slot: Slot, visited: Set<string>): boolean {
    for (const id of slot.ids) {
      if (used.has(id) || visited.has(id)) continue
      visited.add(id)
      const prior = owner.get(id)
      if (!prior || place(prior, visited)) {
        owner.set(id, slot)
        return true
      }
    }
    return false
  }
  for (const slot of slots) place(slot, new Set())
  return owner.size
}

function buildSlots(pool: Pool, used: Set<string>) {
  const { lists, papers, settings } = pool
  const slots: Slot[] = []
  for (let round = 0; round < settings.quota; round++) {
    for (const bucket of buckets) slots.push({ bucket, method: '', ids: lists[bucket] })
  }
  const target = capacity(slots, used)
  const methods = ['bridge', 'reference', 'followup']
  while (methods.length < settings.quota) methods.push('recommendation')
  const venues = Array.from({ length: settings.venueMinimum }, () => settings.venues).flat()
  for (const [bucket, targets] of [['scholar', methods], ['conference', venues]] as const) {
    const group = slots.filter(slot => slot.bucket === bucket)
    targets.slice(0, group.length).forEach((method, i) => {
      const slot = group[i]
      slot.ids = lists[bucket].filter(id => papers[id].evidence?.some(e => e.method === method))
      if (capacity(slots, used) === target) slot.method = method
      else slot.ids = lists[bucket]
    })
  }
  return slots
}

function explanation(paper: Paper, method: string) {
  const evidence = paper.evidence?.find(e => e.method === method)
  if (method === 'bridge') return 'Connected to ' + evidence?.seedIds?.length + ' seed papers'
  if (method === 'followup') return 'Cites ' + evidence?.seedTitle
  if (method === 'reference') return 'Cited by ' + evidence?.seedTitle
  if (method === 'recommendation') return 'Recommended from your seed papers'
  if (method === 'exploration') return 'Explore an adjacent topic'
}

export function personalize(pool: Pool, profile: Paper[] = [], negatives: Paper[] = [], excluded: string[] = []) {
  const { papers, settings } = pool
  const used = new Set(excluded)
  const slots = buildSlots(pool, used)
  const picked: Paper[] = []
  const vectors = new Map<Paper, number[] | undefined>()
  for (const p of [...Object.values(papers), ...profile, ...negatives]) vectors.set(p, unitVector(p))

  function similarities(p: Paper, others: Paper[]) {
    const a = vectors.get(p)
    if (!a) return []
    const values = []
    for (const other of others) {
      const b = vectors.get(other)
      if (b && a.length === b.length && p.embeddingModel === other.embeddingModel) values.push(cosine(a, b))
    }
    return values
  }

  const preferences = new Map<string, number>()
  const penalties = new Map<string, number>()
  const redundancy = new Map<string, number>()
  for (const p of Object.values(papers)) {
    const top = similarities(p, profile).sort((a, b) => b - a).slice(0, 3)
    const local = Math.max(0, top.reduce((sum, value) => sum + value, 0) / top.length)
    const curated = p.curated ?? Math.min(1, (p.tags?.length ?? 0) / 2)
    const interest = top.length ? (p.curated == null ? local : (curated + local) / 2) : curated
    preferences.set(p.id, interest)
    penalties.set(p.id, settings.negativePenalty * Math.max(0, ...similarities(p, negatives)))
  }

  const topics = new Map<string, number>()
  const explored = new Set<string>()
  let arxivPicks = 0
  let dominant: string[] = []
  for (const [index, slot] of slots.entries()) {
    const { bucket } = slot
    const [personal, source, time, diversity] = settings.weights[bucket]
    const exploring = bucket === 'arxiv' && arxivPicks >= settings.quota - settings.exploration
    const ranked = slot.ids.filter(id => !used.has(id)).map(id => {
      const paper = papers[id]
      const [quality, recency] = paper.signals?.[bucket] ?? [0, .5]
      const score = personal * preferences.get(id)! + source * quality + time * recency
        + diversity * (1 - (redundancy.get(id) ?? 0)) - penalties.get(id)!
      const adjacent = exploring && paper.tags?.some(tag => !dominant.includes(tag) && !explored.has(tag))
      return { id, score, adjacent: Boolean(adjacent) }
    })
    ranked.sort((a, b) => Number(b.adjacent) - Number(a.adjacent) || b.score - a.score ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    const target = capacity(slots.slice(index), used)
    for (const { id, score, adjacent } of ranked) {
      used.add(id)
      if (capacity(slots.slice(index + 1), used) + 1 < target) {
        used.delete(id)
        continue
      }
      const paper = papers[id]
      const fallback = paper.evidence?.find(e => e.source === bucket)?.method ?? ''
      const method = adjacent ? 'exploration' : slot.method || fallback
      picked.push({ ...paper, bucket, score, reason: explanation(paper, method) })
      if (bucket === 'arxiv') {
        arxivPicks++
        for (const tag of paper.tags ?? []) {
          if (exploring) explored.add(tag)
          else topics.set(tag, (topics.get(tag) ?? 0) + 1)
        }
        dominant = [...topics.keys()].sort((a, b) => topics.get(b)! - topics.get(a)!).slice(0, 2)
      }
      for (const p of Object.values(papers)) {
        if (!used.has(p.id)) redundancy.set(p.id, Math.max(redundancy.get(p.id) ?? 0, ...similarities(p, [paper])))
      }
      break
    }
  }
  return picked
}
