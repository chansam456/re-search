import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { createWebReadingStore } from './lib/webReadingStore.ts'

const dataRoot = new URL(import.meta.env.BASE_URL + 'data/', window.location.href)

const readingStore = createWebReadingStore()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App dataRoot={dataRoot} readingStore={readingStore} />
  </StrictMode>,
)
