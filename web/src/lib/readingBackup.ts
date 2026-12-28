import { isRecord } from './papers.ts'
import { hydrateReadingSnapshot, readingFields } from './readingState.ts'
import type { ReadingSnapshot, ReadingStore } from './readingState.ts'

export function serializeReadingBackup(snapshot: ReadingSnapshot) {
  const { version, saved, finished, negative, editions, theme, season } = snapshot
  return JSON.stringify({ version, saved, finished, negative, editions, theme, season }, null, 2)
}

export function parseReadingBackup(text: string): ReadingSnapshot {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('The reading backup is not valid JSON.')
  }
  if (!isRecord(data) || typeof data.version !== 'number') {
    throw new Error('The reading backup is missing its version.')
  }
  if (data.version !== 1) throw new Error('This reading backup version is unsupported.')
  for (const [field, validate] of Object.entries(readingFields)) {
    if (!validate(data[field])) throw new Error('Invalid reading backup field: ' + field)
  }
  return hydrateReadingSnapshot(data)
}

export async function importReadingBackup(
  store: ReadingStore, text: string, confirmReplacement: () => boolean | Promise<boolean>,
): Promise<boolean> {
  const snapshot = parseReadingBackup(text)
  const current = await store.load()
  const defaults = hydrateReadingSnapshot({})
  const hasReadingData = current.saved.length > 0 || current.negative.length > 0 ||
    Object.keys(current.finished).length > 0 || Object.keys(current.editions).length > 0 ||
    current.theme !== defaults.theme || current.season !== defaults.season
  if (hasReadingData && !await confirmReplacement()) return false
  await store.dispatch({ type: 'replace', snapshot })
  return true
}
