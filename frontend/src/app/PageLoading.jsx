import { TableSkeleton } from '../components/ui'

// Shown for the moment a screen is being downloaded.
export function PageLoading({ full = false }) {
  return (
    <div className={full ? 'mx-auto max-w-3xl px-4 py-10' : ''} role="status" aria-label="Loading">
      <TableSkeleton rows={4} />
    </div>
  )
}
