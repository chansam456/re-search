import { isRecord } from './papers.ts'
import { applyReadingAction, hydrateReadingSnapshot, readingStorageKey } from './readingState.ts'
import type { ReadingSnapshot, ReadingStore } from './readingState.ts'

export { readingStorageKey } from './readingState.ts'

const legacyKeys = {
  saved: 'research:v1:saved',
  finished: 'research:finished',
  negative: 'research:negative',
  editions: 'research:editions',
  theme: 'research:v1:theme',
  season: 'research:v1:maple-season',
}

function decode(raw: string | null | undefined): unknown {
  try {
    return raw == null ? undefined : JSON.parse(raw)
  } catch {
    return undefined
  }
}

export function createWebReadingStore(
  storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage,
): ReadingStore {
  const listeners = new Set<(snapshot: ReadingSnapshot) => void>()
  let snapshot: ReadingSnapshot | undefined
  let storedRaw: string | null | undefined
  let migrationPending = false
  let writeFailed = false

  function read(key: string) {
    try {
      return storage().getItem(key)
    } catch {
      return undefined
    }
  }

  function current() {
    const raw = read(readingStorageKey)
    if (snapshot && (raw === storedRaw || raw === undefined || writeFailed)) return snapshot
    storedRaw = raw
    migrationPending = false

    if (raw === null) {
      const fields = Object.entries(legacyKeys).map(([field, key]) => {
        const value = read(key)
        if (value != null) migrationPending = true
        return [field, field === 'theme' ? value : decode(value)]
      })
      snapshot = hydrateReadingSnapshot(Object.fromEntries(fields))
    } else {
      const stored = decode(raw)
      snapshot = hydrateReadingSnapshot(isRecord(stored) && stored.version === 1 ? stored : {})
    }
    return snapshot
  }

  function notify(next: ReadingSnapshot) {
    for (const listener of listeners) listener(next)
  }

  function storageChanged(event: StorageEvent) {
    if (event.key !== null && event.key !== readingStorageKey) return
    const previous = snapshot
    const next = current()
    if (next !== previous) notify(next)
  }

  return {
    async load() {
      return current()
    },
    async dispatch(action) {
      const loaded = snapshot
      const previous = current()
      const next = applyReadingAction(previous, action)
      const changed = next !== previous && JSON.stringify(next) !== JSON.stringify(previous)
      if (changed) snapshot = next
      const updated = changed ? next : previous
      try {
        if (changed || writeFailed || migrationPending) {
          const serialized = JSON.stringify(updated)
          storage().setItem(readingStorageKey, serialized)
          storedRaw = serialized
          writeFailed = false
          migrationPending = false
        }
      } catch {
        writeFailed = true
        throw new Error('Reading changes could not be saved on this device.')
      } finally {
        if (updated !== loaded) notify(updated)
      }
      return updated
    },
    subscribe(listener) {
      if (listeners.size === 0) globalThis.addEventListener?.('storage', storageChanged)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) globalThis.removeEventListener?.('storage', storageChanged)
      }
    },
  }
}
