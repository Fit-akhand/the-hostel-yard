import { useEffect, useMemo, useRef } from 'react'
import { ImagePlus, Paperclip, X } from 'lucide-react'
import { Button } from '../ui'
import { PhotoButton } from '../camera/PhotoButton'
import { expenseApi, paymentApi } from '../../services/apis'
import { compressImage } from '../../utils/imageCompress'
import { toast } from '../../store/toastStore'

// Attaches the photo once the payment is saved. The payment stays saved if the photo fails.
export async function attachPaymentPhoto(paymentId, file) {
  if (!file) return false
  try {
    await paymentApi.addProof(paymentId, await compressImage(file))
    return true
  } catch (error) {
    toast.error(`The payment is saved, but the photo was not attached: ${error.message}`)
    return false
  }
}

// The bill of an expense, once the expense is saved. The expense stays saved if the photo fails.
export async function attachBill(expenseId, file) {
  if (!file) return
  try {
    await expenseApi.addBill(expenseId, await compressImage(file))
  } catch (error) {
    toast.error(`The expense is saved, but the bill was not attached: ${error.message}`)
  }
}

// A photo of the rent money or the payment screen: click it now, or choose one already on the device.
export function PhotoPicker({ file, onChange, label = 'Rent photo (optional)', title = 'Rent photo' }) {
  const input = useRef(null)
  const preview = useMemo(() => (file?.type?.startsWith('image/') ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  return (
    <div className="grid grid-cols-1 gap-2">
      <p className="text-[13px] font-semibold text-ink-800">{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        <PhotoButton title={title} label="Click photo" onPhoto={onChange} />
        <input ref={input} type="file" accept="image/*,application/pdf" className="sr-only" aria-label={`Choose: ${title.toLowerCase()}`} onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) onChange(chosen) }} />
        <Button type="button" size="sm" variant="secondary" onClick={() => input.current?.click()}><ImagePlus size={15} /> Choose photo</Button>
      </div>
      {file ? (
        <div className="flex items-center gap-3 rounded-xl border border-line p-2">
          {preview ? <img src={preview} alt="The photo to attach" className="h-16 w-16 rounded-lg object-cover" /> : null}
          <p className="min-w-0 flex-1 truncate text-sm text-ink-800">{file.name}</p>
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}><X size={15} /> Remove</Button>
        </div>
      ) : null}
    </div>
  )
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
