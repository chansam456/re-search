import { arxivPaperId, DEFAULT_RECENT_DAYS, isRecentDays } from '../src/lib/recentHistory.ts'
import type { RecentHistory } from '../src/lib/recentHistory.ts'
import type { FirefoxBrowser, FirefoxPermissions, FirefoxStorage, HistoryRemoval, StorageListener } from './browser.ts'

const recentDaysKey = 'research:recent-days'
const historyPermission = { permissions: ['history'] }
const arxivOrigin = 'https://export.arxiv.org/*'
const metadataPermission = { origins: [arxivOrigin], data_collection: ['browsingActivity'] }

export function createRecentDaysPreference(storage: FirefoxStorage) {
  const parse = (value: unknown) => isRecentDays(value) ? value : DEFAULT_RECENT_DAYS
  return {
    async load() {
      const values = await storage.local.get(recentDaysKey)
      return parse(values[recentDaysKey])
    },
    save(days: number) {
      return storage.local.set({ [recentDaysKey]: days })
    },
    subscribe(onDays: (days: number) => void) {
      const listener: StorageListener = (changes, area) => {
        const change = changes[recentDaysKey]
        if (area === 'local' && change && change.oldValue !== change.newValue) onDays(parse(change.newValue))
      }
      storage.onChanged.addListener(listener)
      return () => storage.onChanged.removeListener(listener)
    },
  }
}

export function createFirefoxRecentHistory(browser: FirefoxBrowser): RecentHistory {
  const { permissions, storage } = browser
  const days = createRecentDaysPreference(storage)
  return {
    hasPermission: () => permissions.contains(historyPermission),
    requestPermission: () => permissions.request(historyPermission),
    async hasMetadataPermission() {
      const granted = await permissions.getAll()
      return Boolean(granted.data_collection?.includes('browsingActivity')) &&
        permissions.contains(metadataPermission)
    },
    requestMetadataPermission: () => permissions.request(metadataPermission),
    getDays: days.load,
    async search(query) {
      if (!browser.history) throw new Error('Firefox history is unavailable.')
      return browser.history.search(query)
    },
    subscribe(onChange) {
      const onPermissionChange = (changed: FirefoxPermissions) => {
        if (changed.permissions?.includes('history') || changed.origins?.includes(arxivOrigin) ||
          changed.data_collection?.includes('browsingActivity')) onChange()
      }
      const unsubscribeDays = days.subscribe(onChange)
      permissions.onAdded.addListener(onPermissionChange)
      permissions.onRemoved.addListener(onPermissionChange)
      return () => {
        unsubscribeDays()
        permissions.onAdded.removeListener(onPermissionChange)
        permissions.onRemoved.removeListener(onPermissionChange)
      }
    },
    subscribeRemovals(onRemove) {
      const event = browser.history?.onVisitRemoved
      const listener = ({ allHistory, urls }: HistoryRemoval) => {
        if (allHistory || urls.some(arxivPaperId)) onRemove()
      }
      event?.addListener(listener)
      return () => {
        try {
          event?.removeListener(listener)
        } catch (error) {
          // Firefox can invalidate the history event before notifying us of revocation.
          if (browser.history?.onVisitRemoved === event) throw error
        }
      }
    },
  }
}
