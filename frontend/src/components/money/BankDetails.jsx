import { Copy } from 'lucide-react'
import { toast } from '../../store/toastStore'

const ROWS = [['holder', 'Account holder'], ['accountNumber', 'Account number'], ['ifsc', 'IFSC'], ['bankName', 'Bank']]

const copy = async (label, value) => {
  try {
    await navigator.clipboard.writeText(value)
    toast.success(`${label} copied.`)
  } catch {
    toast.error('Could not copy. Press and hold the text to copy it.')
  }
}

// The business bank account, each line with its own copy button.
export function BankDetails({ bank }) {
  if (!bank?.accountNumber) return null
  return (
    <dl className="grid gap-1 text-sm">
      {ROWS.map(([key, label]) => (
        <div key={key} className="flex items-center justify-between gap-2 border-b border-line py-1 last:border-0">
          <div className="min-w-0">
            <dt className="text-xs text-ink-500">{label}</dt>
            <dd className="break-all font-semibold text-ink-950">{bank[key]}</dd>
          </div>
          <button type="button" onClick={() => copy(label, bank[key])} aria-label={`Copy ${label.toLowerCase()}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line text-ink-700 hover:border-brand hover:text-brand">
            <Copy size={16} />
          </button>
        </div>
      ))}
    </dl>
  )
}
