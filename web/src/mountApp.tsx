import { StrictMode } from 'react'
import type { ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

export function mountApp(props: ComponentProps<typeof App>) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App {...props} />
    </StrictMode>,
  )
}
