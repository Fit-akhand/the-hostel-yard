import { useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { pictureApi } from '../../services/apis'
import { Button, Card } from '../ui'
import { PrivateImage } from '../docs/PrivateFile'
import { compressImage } from '../../utils/imageCompress'
import { toast } from '../../store/toastStore'
import { initials } from '../../utils/format'

export const useMyPicture = (enabled = true) => {
  const query = useQuery({ queryKey: ['my-picture'], queryFn: pictureApi.info, enabled, retry: false, staleTime: 60000 })
  // The date in the address makes a new picture show at once.
  return query.data?.updatedAt ? `${pictureApi.mineUrl()}?v=${encodeURIComponent(query.data.updatedAt)}` : null
}

// A resident adds or changes their own profile picture. Booking photo and ID are changed only by the team.
export function MyProfilePicture({ name }) {
  const input = useRef(null)
  const qc = useQueryClient()
  const url = useMyPicture()
  const done = (message) => (data) => { toast.success(message); qc.setQueryData(['my-picture'], data) }
  const fail = (e) => toast.error(e.message)
  const save = useMutation({ mutationFn: async (file) => pictureApi.save(await compressImage(file, { maxSide: 800 })), onSuccess: done('Profile picture saved.'), onError: fail })
  const remove = useMutation({ mutationFn: pictureApi.remove, onSuccess: done('Profile picture removed.'), onError: fail })
  return (
    <Card className="mb-4 flex flex-wrap items-center gap-4 p-5">
      {url ? <PrivateImage src={url} alt="Your profile picture" className="h-20 w-20 rounded-full border border-line object-cover" /> : <span className="flex h-20 w-20 items-center justify-center rounded-full bg-brand-soft text-xl font-bold text-brand" aria-hidden="true">{initials(name)}</span>}
      <div className="grid gap-2">
        <p className="text-sm font-semibold text-ink-950">Profile picture</p>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Profile picture" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) save.mutate(file) }} />
          <Button size="sm" variant="secondary" loading={save.isPending} onClick={() => input.current?.click()}>{url ? 'Change picture' : 'Add picture'}</Button>
          {url ? <Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => remove.mutate()}>Remove</Button> : null}
        </div>
      </div>
    </Card>
  )
}
