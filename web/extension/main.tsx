import { mountApp } from '../src/mountApp.tsx'
import { firefoxBrowser } from './browser.ts'
import { createFirefoxReadingStore } from './readingStore.ts'

mountApp({
  dataRoot: new URL('https://chansam456.github.io/re-search/data/'),
  readingStore: createFirefoxReadingStore(firefoxBrowser),
  openPreferences: () => firefoxBrowser.runtime.openOptionsPage(),
})
