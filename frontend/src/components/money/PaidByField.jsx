import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { expenseApi } from '../../services/apis'
import { isOnlineMethod } from '../../utils/expenses'
import { Field, Select } from '../ui'

export const usePayers = (propertyId) => useQuery({ queryKey: ['expense-payers', propertyId], queryFn: () => expenseApi.payers(propertyId), enabled: Boolean(propertyId) })

// Whose money it was. Online payments always carry the one name from Rent rules; for cash a person is chosen.
// `current` is the payer already on a saved expense: { key, name }. Nothing is chosen for the user then.
export function PaidByField({ propertyId, method, value, onChange, current }) {
  const payers = usePayers(propertyId)
  const online = isOnlineMethod(method)
  const me = payers.data?.me
  useEffect(() => {
    if (!online && !value && !current && me) onChange(me)
    // Only when the list arrives or the method changes, so an emptied choice is not filled again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, online])

  if (online) {
    const name = current?.online && current.name ? current.name : payers.data?.onlineName
    return (
      <div className="grid gap-1.5">
        <p className="text-[13px] font-semibold tracking-[-0.01em] text-ink-800">Paid by</p>
        <p className="rounded-xl border border-line bg-ink-50 px-3.5 py-3 text-sm font-medium text-ink-950">{payers.isLoading ? 'Loading…' : name || 'Not set yet'}</p>
        {payers.data && !name ? <p className="text-xs text-warning">The owner has to write the name for online payments once, in Menu → Rent rules.</p> : null}
      </div>
    )
  }
  const people = payers.data?.people || []
  const missing = current?.key && !current.online && !people.some((p) => p.key === current.key)
  return (
    <Field label={method === 'CASH' ? 'Cash spent by' : 'Paid by'} required={!current} error={payers.isError ? payers.error.message : undefined}>
      <Select aria-label={method === 'CASH' ? 'Cash spent by' : 'Paid by'} value={value} onChange={(e) => onChange(e.target.value)} required={!current || current.online}>
        <option value="">{payers.isLoading ? 'Loading…' : current && !current.online ? 'Not written' : 'Choose a person'}</option>
        {missing ? <option value={current.key}>{current.name}</option> : null}
        {people.map((p) => <option key={p.key} value={p.key}>{p.name === p.role ? p.name : `${p.name} · ${p.role}`}</option>)}
      </Select>
    </Field>
  )
}
