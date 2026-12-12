import { useEffect } from 'react'

// Stops the page behind a menu or dialog from scrolling. Counted, so two open layers do not unlock each other.
let locks = 0
let saved = null

export function useScrollLock(active) {
  useEffect(() => {
    if (!active) return undefined
    const root = document.documentElement
    if (locks === 0) {
      saved = { html: root.style.overflow, body: document.body.style.overflow }
      root.style.overflow = 'hidden'
      document.body.style.overflow = 'hidden'
    }
    locks += 1
    return () => {
      locks -= 1
      if (locks === 0 && saved) {
        root.style.overflow = saved.html
        document.body.style.overflow = saved.body
        saved = null
      }
    }
  }, [active])
}
