export type StorageChange = { oldValue?: unknown; newValue?: unknown }
export type StorageListener = (changes: Record<string, StorageChange>, area: string) => void

export type FirefoxStorage = {
  local: {
    get(key: string): Promise<Record<string, unknown>>
    set(items: Record<string, unknown>): Promise<void>
  }
  onChanged: {
    addListener(listener: StorageListener): void
    removeListener(listener: StorageListener): void
  }
}

export type FirefoxBrowser = {
  storage: FirefoxStorage
  runtime: {
    openOptionsPage(): Promise<void>
    sendMessage(message: unknown): Promise<unknown>
    onMessage: { addListener(listener: (message: unknown) => Promise<unknown> | undefined): void }
  }
}

declare const browser: FirefoxBrowser
export const firefoxBrowser = browser
