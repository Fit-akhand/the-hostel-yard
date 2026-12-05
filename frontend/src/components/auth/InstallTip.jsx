import { useEffect, useState } from 'react'
import { Download, Share, X } from 'lucide-react'

export const isInstalledApp = () => {
  try { return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true } catch { return false }
}

// On a phone's browser: how to put the site on the home screen so it opens like an app.
export function InstallTip() {
  const [prompt, setPrompt] = useState(null)
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('thy-install-hidden') === '1' } catch { return false } })
  useEffect(() => {
    const on = (event) => { event.preventDefault(); setPrompt(event) }
    window.addEventListener('beforeinstallprompt', on)
    return () => window.removeEventListener('beforeinstallprompt', on)
  }, [])
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  if (hidden || isInstalledApp() || (!prompt && !ios)) return null
  const close = () => { setHidden(true); try { localStorage.setItem('thy-install-hidden', '1') } catch { /* private window */ } }
  const install = async () => {
    await prompt.prompt()
    setPrompt(null)
  }
  return (
    <div className="mt-6 flex items-start gap-3 rounded-2xl border border-line bg-card p-3.5 sm:hidden" role="note">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand" aria-hidden="true">{prompt ? <Download size={18} /> : <Share size={18} />}</span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-ink-950">Use it like an app</p>
        {prompt
          ? <p className="text-ink-600">Put it on your home screen. It opens full screen.</p>
          : <p className="text-ink-600">Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>}
        {prompt ? <button type="button" onClick={install} className="mt-2 inline-flex h-9 items-center rounded-lg bg-brand px-3 text-[13px] font-semibold text-white">Install app</button> : null}
      </div>
      <button type="button" onClick={close} aria-label="Hide this tip" className="-m-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-500"><X size={16} /></button>
    </div>
  )
}
