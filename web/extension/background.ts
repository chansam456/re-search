import { firefoxBrowser } from './browser.ts'
import { createReadingMessageHandler } from './readingStore.ts'

firefoxBrowser.runtime.onMessage.addListener(createReadingMessageHandler(firefoxBrowser.storage.local))
