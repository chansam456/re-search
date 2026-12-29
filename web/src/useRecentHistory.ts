import { useEffect, useReducer, useState } from 'react'
import { DAY_MS, loadRecentEntries, resolveRecentMetadata } from './lib/recentHistory.ts'
import type { RecentEntry, RecentHistory } from './lib/recentHistory.ts'

type RecentState =
  | { status: 'checking' | 'permission' | 'error' }
  | { status: 'ready'; days: number; entries: RecentEntry[] }

export function useRecentHistory(history: RecentHistory | undefined, selected: boolean) {
  const [state, setState] = useState<RecentState>({ status: 'checking' })
  const [metadataStatus, setMetadataStatus] = useState<'loading' | 'permission' | 'ready' | 'error'>('loading')
  const [attempt, nextAttempt] = useReducer((value: number) => value + 1, 0)

  useEffect(() => {
    if (!history) return
    const source = history
    let request: AbortController | undefined
    let expiry: number | undefined
    let stopRemovals: (() => void) | undefined

    function stopLookup() {
      request?.abort()
      window.clearTimeout(expiry)
    }

    function showEntries(entries: RecentEntry[], days: number) {
      window.clearTimeout(expiry)
      const now = Date.now()
      const visible = entries.filter(entry => entry.lastVisitedAt + days * DAY_MS > now)
      setState({ status: 'ready', days, entries: visible })
      const oldest = visible.at(-1)
      if (oldest) {
        const delay = Math.min(oldest.lastVisitedAt + days * DAY_MS - now, 2_147_483_647)
        expiry = window.setTimeout(() => showEntries(visible, days), delay)
      }
    }

    async function refresh() {
      stopLookup()
      request = new AbortController()
      const { signal } = request
      try {
        const allowed = await source.hasPermission()
        if (signal.aborted) return
        if (!allowed) {
          stopRemovals?.()
          stopRemovals = undefined
          setState({ status: 'permission' })
          return
        }
        stopRemovals ??= source.subscribeRemovals(() => void refresh())
        const days = await source.getDays()
        const entries = await loadRecentEntries(source, days, Date.now(), signal)
        if (signal.aborted) return
        showEntries(entries, days)
        if (!entries.some(entry => !entry.title)) {
          setMetadataStatus('ready')
          return
        }
        try {
          if (!await source.hasMetadataPermission()) {
            if (!signal.aborted) setMetadataStatus('permission')
            return
          }
          if (signal.aborted) return
          setMetadataStatus('loading')
          const resolved = await resolveRecentMetadata(entries, signal)
          if (!signal.aborted) {
            showEntries(resolved.entries, days)
            setMetadataStatus(resolved.complete ? 'ready' : 'error')
          }
        } catch {
          if (!signal.aborted) setMetadataStatus('error')
        }
      } catch {
        if (!signal.aborted) setState({ status: 'error' })
      }
    }

    const onFocus = () => void refresh()
    const unsubscribe = source.subscribe(() => {
      setState({ status: 'checking' })
      if (selected) void refresh()
    })
    if (selected) {
      window.addEventListener('focus', onFocus)
      void refresh()
    }
    return () => {
      stopLookup()
      stopRemovals?.()
      unsubscribe()
      window.removeEventListener('focus', onFocus)
    }
  }, [history, selected, attempt])

  function retry() {
    setState({ status: 'checking' })
    nextAttempt()
  }

  return { state, metadataStatus, retry }
}
