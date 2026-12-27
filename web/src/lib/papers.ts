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
