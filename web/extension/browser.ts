import type { HistoryItem, RecentHistory } from '../src/lib/recentHistory.ts'

export type StorageChange = { oldValue?: unknown; newValue?: unknown }
export type StorageListener = (changes: Record<string, StorageChange>, area: string) => void

type FirefoxEvent<Listener> = {
  addListener(listener: Listener): void
  removeListener(listener: Listener): void
}

export type FirefoxPermissions = { permissions?: string[]; origins?: string[]; data_collection?: string[] }
type PermissionListener = (permissions: FirefoxPermissions) => void
export type HistoryRemoval = { allHistory: boolean; urls: string[] }

export type FirefoxStorage = {
  local: {
    get(key: string): Promise<Record<string, unknown>>
    set(items: Record<string, unknown>): Promise<void>
  }
  onChanged: FirefoxEvent<StorageListener>
}

export type FirefoxBrowser = {
  storage: FirefoxStorage
  permissions: {
    getAll(): Promise<FirefoxPermissions>
    contains(permissions: FirefoxPermissions): Promise<boolean>
    request(permissions: FirefoxPermissions): Promise<boolean>
    onAdded: FirefoxEvent<PermissionListener>
    onRemoved: FirefoxEvent<PermissionListener>
  }
  history?: {
    search(query: Parameters<RecentHistory['search']>[0]): Promise<HistoryItem[]>
    onVisitRemoved: FirefoxEvent<(removed: HistoryRemoval) => void>
  }
  runtime: {
    openOptionsPage(): Promise<void>
    sendMessage(message: unknown): Promise<unknown>
    onMessage: { addListener(listener: (message: unknown) => Promise<unknown> | undefined): void }
  }
}

declare const browser: FirefoxBrowser
export const firefoxBrowser = browser
