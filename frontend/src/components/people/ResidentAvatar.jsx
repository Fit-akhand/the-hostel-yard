import { useState } from 'react'
import { pictureApi } from '../../services/apis'
import { PrivateImage } from '../docs/PrivateFile'
import { cx, initials } from '../../utils/format'

// A resident's profile picture, or their initials when there is none (or you may not see it).
export function ResidentAvatar({ tenantId, name, pictureAt, className = 'h-10 w-10 rounded-full text-sm', fallback }) {
  const [broken, setBroken] = useState(null)
  if (tenantId && pictureAt && broken !== pictureAt) {
    return <PrivateImage src={pictureApi.residentUrl(tenantId, pictureAt)} alt={`Photo of ${name}`} loading="lazy" onError={() => setBroken(pictureAt)} className={cx('shrink-0 border border-line object-cover', className)} />
  }
  return fallback ?? <span aria-hidden="true" className={cx('flex shrink-0 items-center justify-center bg-brand-soft font-bold text-brand', className)}>{initials(name)}</span>
}
