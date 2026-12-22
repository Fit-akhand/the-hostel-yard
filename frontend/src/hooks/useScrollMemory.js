import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

const places = new Map()

// A new page opens at its top. Going back returns to where the list was left.
export function useScrollMemory() {
  const { key, pathname } = useLocation()
  const type = useNavigationType()
  const last = useRef(pathname)

  useEffect(() => {
    const save = () => places.set(key, window.scrollY)
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
  }, [key])

  useLayoutEffect(() => {
    if (last.current === pathname) return undefined
    last.current = pathname
    const wanted = type === 'POP' ? places.get(key) || 0 : 0
    window.scrollTo(0, 0)
    if (!wanted) return undefined
    // The list may still be loading, so keep trying for a moment, until it is long enough or the person scrolls.
    let tries = 0
    const timer = setInterval(() => {
      tries += 1
      if (document.documentElement.scrollHeight >= wanted + window.innerHeight || tries > 20) {
        window.scrollTo(0, wanted)
        clearInterval(timer)
      }
    }, 60)
    const stop = () => clearInterval(timer)
    window.addEventListener('touchstart', stop, { passive: true, once: true })
    return () => { stop(); window.removeEventListener('touchstart', stop) }
  }, [key, pathname, type])
}
