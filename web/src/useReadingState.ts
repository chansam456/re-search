import { useCallback, useEffect, useState } from 'react'
import type { ReadingAction, ReadingSnapshot, ReadingStore } from './lib/readingState'

export function useReadingState(store: ReadingStore) {
  const [snapshot, setSnapshot] = useState<ReadingSnapshot | null>(null)
  const [storageError, setStorageError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let notified = false
    const unsubscribe = store.subscribe(next => {
      notified = true
      if (active) setSnapshot(next)
    })
    store.load().then(next => {
      if (active && !notified) setSnapshot(next)
    }, () => {
      if (active) setStorageError('Reading data could not be loaded.')
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [store])

  const dispatch = useCallback(async (action: ReadingAction) => {
    try {
      const updated = await store.dispatch(action)
      setStorageError(null)
      return updated
    } catch {
      setStorageError('Reading changes could not be saved on this device.')
      return null
    }
  }, [store])

  return { snapshot, storageError, dispatch }
}
