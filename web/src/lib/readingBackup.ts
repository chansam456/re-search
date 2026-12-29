import { isRecord } from './papers.ts'
import { hydrateReadingSnapshot, readingFields, ReadingReplacementRequired } from './readingState.ts'
import type { ReadingSnapshot, ReadingStore } from './readingState.ts'

export function serializeReadingBackup(snapshot: ReadingSnapshot) {
  const { version, saved, finished, negative, editions, theme, season } = snapshot
  const text = JSON.stringify({ version, saved, finished, negative, editions, theme, season }, null, 2)
  parseReadingBackup(text)
  return text
}

export function downloadReadingBackup(snapshot: ReadingSnapshot) {
  const text = serializeReadingBackup(snapshot)
  const backup = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(backup)
  const download = document.createElement('a')
  download.href = url
  download.download = 'research-reading-backup.json'
  download.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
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
  try {
    await store.dispatch({ type: 'replace', snapshot })
  } catch (error) {
    if (!(error instanceof ReadingReplacementRequired)) throw error
    if (!await confirmReplacement()) return false
    await store.dispatch({ type: 'replace', snapshot, confirmed: true })
  }
  return true
}
