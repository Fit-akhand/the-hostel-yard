import { useRef } from 'react'
import { ImagePlus } from 'lucide-react'
import { Button } from '../ui'
import { PhotoButton } from '../camera/PhotoButton'

// Two buttons: click a photo now, or choose one already on the device.
export function PhotoSource({ onPhoto, title = 'Take photo', disabled }) {
  const input = useRef(null)
  return (
    <span className="flex flex-wrap items-center gap-2">
      <PhotoButton title={title} label="Click photo" variant="secondary" disabled={disabled} onPhoto={onPhoto} />
      <input ref={input} type="file" accept="image/*" className="sr-only" aria-label={`Choose a photo: ${title}`} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onPhoto(file) }} />
      <Button type="button" size="sm" variant="secondary" disabled={disabled} onClick={() => input.current?.click()}><ImagePlus size={15} /> Choose photo</Button>
    </span>
  )
}
