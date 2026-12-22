import { useEffect, useRef } from 'react'

// On a phone, the Back button closes the open sheet or menu instead of leaving the page behind it.
// One marked history entry stands for all open layers; Back closes the top one.
const layers = []
let skipPop = false
const marked = () => Boolean(window.history.state?.thySheet)
const mark = () => window.history.pushState({ ...window.history.state, thySheet: true }, '')

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (skipPop) { skipPop = false; return }
    const top = layers[layers.length - 1]
    if (!top) return
    top.close()
    // The layer below stays open and still needs its own Back.
    setTimeout(() => { if (layers.length && !marked()) mark() }, 0)
  })
}

export function useBackCloses(active, onClose) {
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    if (!active || !window.matchMedia('(max-width: 1023px)').matches) return undefined
    const layer = { close: () => close.current?.() }
    layers.push(layer)
    if (!marked()) mark()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      // Closed with a button: take the marked entry away again. After a link was followed the entry is no longer the current one.
      setTimeout(() => {
        if (!layers.length && marked()) { skipPop = true; window.history.back() }
      }, 0)
    }
  }, [active])
}
