import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { Button } from '../ui'
import { parseUpiText } from '../../utils/upiText'
import { formatINR } from '../../utils/format'

// Makes the photo easier to read: a sensible size, grey, and dark screenshots turned light.
async function prepare(file) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(3, Math.max(1100 / bitmap.width, 0.3), 2400 / bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()

  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  const pixels = image.data
  let brightness = 0
  for (let i = 0; i < pixels.length; i += 4) {
    const grey = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]
    pixels[i] = pixels[i + 1] = pixels[i + 2] = grey
    brightness += grey
  }
  if (brightness / (pixels.length / 4) < 110) for (let i = 0; i < pixels.length; i += 4) pixels[i] = pixels[i + 1] = pixels[i + 2] = 255 - pixels[i]
  context.putImageData(image, 0, 0)
  return canvas
}

// The photo is read here on this device; reading it uploads nothing.
async function readPhoto(file, onProgress) {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js',
    corePath: '/ocr',
    langPath: '/ocr',
    workerBlobURL: false,
    logger: (m) => { if (m.status === 'recognizing text') onProgress(Math.round(m.progress * 100)) },
  })
  try {
    const { data } = await worker.recognize(await prepare(file))
    return data.text
  } finally {
    await worker.terminate()
  }
}

// "Read from payment photo": takes or picks a UPI payment screenshot and hands back the amount and UTR.
export function UpiPhoto({ onRead, onFile, expected = 0 }) {
  const input = useRef(null)
  const [state, setState] = useState({ busy: false, progress: 0 })

  useEffect(() => () => { if (state.preview) URL.revokeObjectURL(state.preview) }, [state.preview])

  const pick = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    onFile?.(file)
    const preview = URL.createObjectURL(file)
    setState({ busy: true, progress: 0, preview })
    try {
      const text = await readPhoto(file, (progress) => setState((s) => ({ ...s, progress })))
      const result = parseUpiText(text, { expected })
      setState({ busy: false, preview, result })
      onRead(result)
    } catch {
      setState({ busy: false, preview, error: 'The photo could not be read. Type the amount and transaction ID.' })
    }
  }

  const r = state.result
  return (
    <div className="grid gap-2">
      <input ref={input} type="file" accept="image/*" className="sr-only" aria-label="Payment photo" onChange={pick} />
      <div>
        <Button type="button" size="sm" variant="secondary" loading={state.busy} onClick={() => input.current?.click()}><Camera size={15} /> Read from payment photo</Button>
        {state.busy ? <span className="ml-3 text-sm text-ink-600" role="status">Reading the photo{state.progress ? ` ${state.progress}%` : '…'}</span> : null}
      </div>
      {state.error ? <p className="text-sm text-danger" role="alert">{state.error}</p> : null}
      {state.preview && !state.busy ? (
        <div className="flex flex-wrap items-start gap-3 rounded-xl border border-line p-3 text-sm">
          <a href={state.preview} target="_blank" rel="noreferrer"><img src={state.preview} alt="The payment photo" className="max-h-40 w-24 rounded-lg object-cover object-top" /></a>
          {r ? (
            <div className="min-w-0 flex-1 basis-48" role="status">
              <p>Amount: <strong>{r.amount ? formatINR(r.amount) : 'not found'}</strong>{r.amount && !r.amountSure ? ' (please check)' : ''}</p>
              <p className="break-all">Transaction ID (UTR): <strong>{r.utr || 'not found'}</strong>{r.utr && !r.utrSure ? ' (please check)' : ''}</p>
              {r.looksUnpaid ? <p className="mt-1 font-semibold text-danger">This looks like a failed or pending payment. Check it before saving.</p> : null}
              {expected && r.amount && r.amount !== expected ? <p className="mt-1 text-warning">The amount due is {formatINR(expected)}, which is different.</p> : null}
              <p className="mt-1 text-xs text-ink-500">Compare with the photo. A screenshot does not prove the money arrived; check your account.</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
