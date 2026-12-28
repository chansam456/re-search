import { isRecord } from '../src/lib/papers.ts'
import {
  applyReadingAction, hydrateReadingSnapshot, readingStorageKey, ReadingReplacementRequired,
} from '../src/lib/readingState.ts'
import type { ReadingAction, ReadingSnapshot, ReadingStore } from '../src/lib/readingState.ts'
import type { FirefoxBrowser, FirefoxStorage, StorageListener } from './browser.ts'

const dispatchMessage = 'research:dispatch-reading-action'
type ReadingReply = { status: 'ok'; snapshot: ReadingSnapshot } | { status: 'confirmation-required' }

function decodeSnapshot(value: unknown) {
  return hydrateReadingSnapshot(isRecord(value) && value.version === 1 ? value : {})
}

async function loadSnapshot(storage: FirefoxStorage['local']) {
  const values = await storage.get(readingStorageKey)
  return decodeSnapshot(values[readingStorageKey])
}

export function createReadingMessageHandler(storage: FirefoxStorage['local']) {
  let queue: Promise<unknown> = Promise.resolve()

  return (message: unknown): Promise<ReadingReply> | undefined => {
    if (!isRecord(message) || message.type !== dispatchMessage || !isRecord(message.action)) return
    const action = message.action as ReadingAction
    const operation = queue.then(async (): Promise<ReadingReply> => {
      const previous = await loadSnapshot(storage)
      let next: ReadingSnapshot
      try {
        next = applyReadingAction(previous, action)
      } catch (error) {
        if (error instanceof ReadingReplacementRequired) return { status: 'confirmation-required' }
        throw error
      }
      if (next !== previous && JSON.stringify(next) !== JSON.stringify(previous)) {
        await storage.set({ [readingStorageKey]: next })
      }
      return { status: 'ok', snapshot: next }
    })
    queue = operation.catch(() => undefined)
    return operation
  }
}

export function createFirefoxReadingStore({ runtime, storage }: FirefoxBrowser): ReadingStore {
  return {
    load: () => loadSnapshot(storage.local),
    async dispatch(action) {
      const reply = await runtime.sendMessage({ type: dispatchMessage, action })
      if (isRecord(reply) && reply.status === 'confirmation-required') throw new ReadingReplacementRequired()
      if (!isRecord(reply) || reply.status !== 'ok' || !isRecord(reply.snapshot)) {
        throw new Error('Firefox did not confirm the reading change.')
      }
      return decodeSnapshot(reply.snapshot)
    },
    subscribe(listener) {
      const onChange: StorageListener = (changes, area) => {
        const change = changes[readingStorageKey]
        if (area !== 'local' || !change || JSON.stringify(change.oldValue) === JSON.stringify(change.newValue)) return
        listener(decodeSnapshot(change.newValue))
      }
      storage.onChanged.addListener(onChange)
      return () => storage.onChanged.removeListener(onChange)
    },
  }
}
