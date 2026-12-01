import { useRef } from 'react'
import { ImagePlus, Paperclip, X } from 'lucide-react'
import { Button } from '../ui'
import { paymentApi } from '../../services/apis'
import { compressImage } from '../../utils/imageCompress'
import { toast } from '../../store/toastStore'

// Attaches the photo once the payment is saved. The payment stays saved if the photo fails.
export async function attachPaymentPhoto(paymentId, file) {
  if (!file) return
  try {
    await paymentApi.addProof(paymentId, await compressImage(file))
  } catch (error) {
    toast.error(`The payment is saved, but the photo was not attached: ${error.message}`)
  }
}

// An optional photo or PDF of the payment, chosen before saving.
export function PhotoAttach({ file, onChange, label = 'Attach payment photo (optional)' }) {
  const input = useRef(null)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={input} type="file" accept="image/*,application/pdf" className="sr-only" aria-label={label}
        onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) onChange(chosen) }}
      />
      {file ? (
        <>
          <span className="flex min-w-0 items-center gap-1.5 text-sm text-ink-800"><Paperclip size={15} className="shrink-0" /> <span className="truncate">Photo will be attached: {file.name}</span></span>
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)} aria-label="Do not attach the photo"><X size={15} /> Remove</Button>
        </>
      ) : (
        <Button type="button" size="sm" variant="secondary" onClick={() => input.current?.click()}><ImagePlus size={15} /> {label}</Button>
      )}
    </div>
  )
}
