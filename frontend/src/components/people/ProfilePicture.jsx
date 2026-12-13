import { useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ImagePlus } from 'lucide-react'
import { pictureApi } from '../../services/apis'
import { Button, Card } from '../ui'
import { PrivateImage } from '../docs/PrivateFile'
import { PhotoButton } from '../camera/PhotoButton'
import { compressImage } from '../../utils/imageCompress'
import { toast } from '../../store/toastStore'
import { initials } from '../../utils/format'

export const useMyPicture = (enabled = true) => {
  const query = useQuery({ queryKey: ['my-picture'], queryFn: pictureApi.info, enabled, retry: false, staleTime: 60000 })
  // The date in the address makes a new picture show at once.
  const url = query.data?.updatedAt ? `${pictureApi.mineUrl()}?v=${encodeURIComponent(query.data.updatedAt)}` : null
  return { url, loaded: query.isSuccess, isLive: Boolean(query.data?.isLivePhoto) }
}

// A resident adds or changes their own profile picture. The owner and managers see it too.
export function MyProfilePicture({ name }) {
  const input = useRef(null)
  const qc = useQueryClient()
  const { url, isLive } = useMyPicture()
  const done = (message) => (data) => { toast.success(message); qc.setQueryData(['my-picture'], data) }
  const fail = (e) => toast.error(e.message)
  const save = useMutation({ mutationFn: async (file) => pictureApi.save(await compressImage(file, { maxSide: 800 })), onSuccess: done('Profile photo saved.'), onError: fail })
  const remove = useMutation({ mutationFn: pictureApi.remove, onSuccess: done('Profile photo removed.'), onError: fail })

  return (
    <Card className="flex flex-wrap items-center gap-4 p-5">
      {url ? <PrivateImage src={url} alt="Your profile photo" className="h-20 w-20 rounded-full border border-line object-cover" /> : <span className="flex h-20 w-20 items-center justify-center rounded-full bg-brand-soft text-xl font-bold text-brand" aria-hidden="true">{initials(name)}</span>}
      <div className="grid gap-2">
        <p className="text-sm font-semibold text-ink-950">Profile photo</p>
        <p className="text-xs text-ink-500">{isLive ? 'This is the photo taken when you booked. Add your own to replace it here; the booking photo stays on file.' : 'Shown on your profile and menu.'}</p>
        <div className="flex flex-wrap gap-2">
          <PhotoButton title="Profile photo" label="Click photo" disabled={save.isPending} onPhoto={(file) => save.mutate(file)} />
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Profile photo" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) save.mutate(file) }} />
          <Button size="sm" variant="secondary" loading={save.isPending} onClick={() => input.current?.click()}><ImagePlus size={15} /> {url ? 'Change photo' : 'Choose photo'}</Button>
          {url && !isLive ? <Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => remove.mutate()}>Remove</Button> : null}
        </div>
      </div>
    </Card>
  )
}

// On the dashboard it is offered only until a photo has been added.
export function AddPictureReminder({ name }) {
  const { url, loaded } = useMyPicture()
  return loaded && !url ? <MyProfilePicture name={name} /> : null
}
