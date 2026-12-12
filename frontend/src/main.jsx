import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.jsx'
import '@fontsource-variable/outfit/index.css'
import './styles/index.css'
import { setUpApp } from './native/setup'

setUpApp()

// A new release replaces the screen files. A tab opened before it reloads once to get the new ones.
window.addEventListener('vite:preloadError', () => {
  if (!navigator.onLine) return
  try {
    if (Date.now() - Number(sessionStorage.getItem('thy-reloaded') || 0) < 60000) return
    sessionStorage.setItem('thy-reloaded', String(Date.now()))
  } catch { return }
  window.location.reload()
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
