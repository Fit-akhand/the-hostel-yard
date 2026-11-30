import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiClient } from '../../services/apiClient'
import { isApp } from '../../native/platform'
import { toast } from '../../store/toastStore'

// Photos and ID files need the sign-in. A browser sends its cookie by itself; the app has to fetch the
// file with its token and show the copy it received.
const download = async (url) => (await apiClient.get(url, { responseType: 'blob' })).data

function useFileSource(url) {
  const [source, setSource] = useState(isApp ? null : url)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
    if (!isApp || !url) { setSource(url); return undefined }
    let local = null
    let gone = false
    setSource(null)
    download(url).then((blob) => {
      if (gone) return
      local = URL.createObjectURL(blob)
      setSource(local)
    }).catch(() => { if (!gone) setFailed(true) })
    return () => { gone = true; if (local) URL.revokeObjectURL(local) }
  }, [url])
  return [source, failed]
}

export function PrivateImage({ src, alt, className, onError, ...props }) {
  const [source, failed] = useFileSource(src)
  useEffect(() => { if (failed) onError?.() }, [failed]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!source) return <span role="img" aria-label={alt} className={`inline-block animate-pulse bg-ink-100 ${className || ''}`} />
  return <img src={source} alt={alt} className={className} onError={onError} {...props} />
}

// A link that opens a file: a new tab in a browser, a full-screen picture in the app.
export function PrivateFileLink({ href, children, ...props }) {
  const [shown, setShown] = useState(null)
  const close = () => { URL.revokeObjectURL(shown); setShown(null) }
  const open = async (event) => {
    event.preventDefault()
    try {
      const blob = await download(href)
      if (!blob.type.startsWith('image/')) { toast.error('PDF files cannot be opened in the app yet. Open it on the website.'); return }
      setShown(URL.createObjectURL(blob))
    } catch (error) {
      toast.error(error.message)
    }
  }

  if (!isApp) return <a href={href} target="_blank" rel="noreferrer" {...props}>{children}</a>
  return (
    <>
      <a href={href} onClick={open} {...props}>{children}</a>
      {shown ? createPortal(
        <button type="button" onClick={close} aria-label="Close the picture" className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4">
          <img src={shown} alt="" className="max-h-full max-w-full object-contain" />
        </button>,
        document.body
      ) : null}
    </>
  )
}
