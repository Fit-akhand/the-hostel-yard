import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../../utils/format'
import { Button } from '../ui'
import { useScrollLock } from '../../hooks/useScrollLock'
import { useBackCloses } from '../../hooks/useBackCloses'

export function Modal({ open, title, children, onClose, footer, wide }) {
  useScrollLock(open)
  useBackCloses(open, onClose)
  useEffect(() => {
    if (!open) return undefined

    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }

    window.addEventListener('keydown', onKey)

    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open) return null

  // Drawn on the page body: inside a glass card the dialog would be boxed into the card.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
    >
      <button
        className="absolute inset-0 bg-navy-950/45 backdrop-blur-[2px] transition-opacity"
        aria-label="Close dialog"
        onClick={onClose}
      />

      <div
        className={cx(
          'thy-sheet relative z-10 max-h-[90dvh] w-full overflow-y-auto',
          'border border-line bg-paper/90 glass-strong pb-[env(safe-area-inset-bottom)]',
          'rounded-t-[24px] shadow-[0_20px_60px_rgba(11,16,32,0.18)]',
          'sm:rounded-[22px] sm:pb-0',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'
        )}
      >
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-ink-300/80" />
        </div>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-paper/75 px-5 py-4 backdrop-blur sm:px-6 sm:py-5">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-semibold tracking-[-0.025em] text-ink-950">
              {title}
            </h2>
          </div>

          <button
            type="button"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-ink-50 text-lg leading-none text-ink-400 transition-all hover:border-ink-200 hover:bg-card hover:text-ink-950 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/10"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="px-5 py-5 sm:px-6 sm:py-6">
          {children}

          {footer ? (
            <div className="sticky bottom-0 -mx-5 mt-6 flex flex-col-reverse gap-2 border-t border-line bg-paper/95 px-5 py-4 backdrop-blur [&>button]:w-full sm:static sm:mx-0 sm:mt-7 sm:flex-row sm:justify-end sm:bg-transparent sm:px-0 sm:pb-0 sm:pt-5 sm:backdrop-blur-none sm:[&>button]:w-auto">
              {footer}
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  )
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  danger,
  loading,
  onConfirm,
  onClose,
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-6 text-ink-600">{description}</div>
    </Modal>
  )
}
