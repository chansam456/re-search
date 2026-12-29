import { mountApp } from '../src/mountApp.tsx'
import { readingFields } from '../src/lib/readingState.ts'
import { firefoxBrowser } from './browser.ts'
import { createFirefoxReadingStore } from './readingStore.ts'
import { createFirefoxRecentHistory } from './recentHistory.ts'

const { theme, savedCount, finishedCount, season } = document.documentElement.dataset

mountApp({
  dataRoot: new URL('https://chansam456.github.io/re-search/data/'),
  readingStore: createFirefoxReadingStore(firefoxBrowser),
  recentHistory: createFirefoxRecentHistory(firefoxBrowser),
  openPreferences: () => firefoxBrowser.runtime.openOptionsPage(),
  startup: readingFields.theme(theme) ? {
    theme,
    savedCount: Number(savedCount),
    finishedCount: finishedCount === undefined ? undefined : Number(finishedCount),
    season: readingFields.season(season) ? season : undefined,
  } : undefined,
})
