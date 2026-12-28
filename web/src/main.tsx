import { createWebReadingStore } from './lib/webReadingStore.ts'
import { mountApp } from './mountApp.tsx'

mountApp({
  dataRoot: new URL(import.meta.env.BASE_URL + 'data/', window.location.href),
  readingStore: createWebReadingStore(),
})
