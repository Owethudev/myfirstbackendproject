import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { observeStoredAppearance } from './services/appearance.ts'
import App from './App.tsx'

observeStoredAppearance()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
