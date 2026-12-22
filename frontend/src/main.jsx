import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.jsx'
import '@fontsource-variable/outfit/index.css'
import './styles/index.css'
import { setUpApp } from './native/setup'

setUpApp()

// A new release replaces the screen files. A tab opened before it reloads once to get the new ones (see theme-init.js).
window.addEventListener('vite:preloadError', () => window.thyFreshFiles?.())

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
