import { useEffect, useState } from 'react'
import { Download, Share } from 'lucide-react'

export const isInstalledApp = () => {
  try { return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true } catch { return false }
}

// Always shown on the sign-in page (unless the app is already installed). The button asks the browser to install the app;
// the browser itself then shows its own "Install" permission box. Where the browser cannot do that, steps are shown.
export function InstallTip() {
  const [prompt, setPrompt] = useState(null)
  const [installed, setInstalled] = useState(isInstalledApp)
  const [steps, setSteps] = useState(false)
  useEffect(() => {
    const on = (event) => { event.preventDefault(); setPrompt(event) }
    const done = () => { setInstalled(true); setPrompt(null) }
    window.addEventListener('beforeinstallprompt', on)
    window.addEventListener('appinstalled', done)
    return () => { window.removeEventListener('beforeinstallprompt', on); window.removeEventListener('appinstalled', done) }
  }, [])
  if (installed) return null
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  const install = async () => {
    if (!prompt) { setSteps(true); return }
    try {
      await prompt.prompt()
      const choice = await prompt.userChoice
      if (choice?.outcome === 'accepted') setInstalled(true)
    } catch { setSteps(true) }
    setPrompt(null)
  }
  return (
    <div className="mt-6 flex items-start gap-3 rounded-2xl border border-line bg-card p-3.5" role="note">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand" aria-hidden="true">{ios ? <Share size={18} /> : <Download size={18} />}</span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-ink-950">Use it like an app</p>
        <p className="text-ink-600">Put it on your home screen. It opens full screen.</p>
        {steps || (ios && !prompt)
          ? <p className="mt-1 text-ink-600">{ios ? <>Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</> : <>Open the browser menu (<strong>⋮</strong>), then tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</>}</p>
          : null}
        {ios ? null : <button type="button" onClick={install} className="mt-2 inline-flex h-9 items-center rounded-lg bg-brand px-3 text-[13px] font-semibold text-white">Download app</button>}
      </div>
    </div>
  )
}
