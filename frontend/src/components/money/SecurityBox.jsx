import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { onboardingApi } from '../../services/apis'
import { Button } from '../ui'
import { MoneyFields, moneyBody, noMoney } from './MoneyFields'
import { useRefreshMoney } from './PaymentRows'
import { toast } from '../../store/toastStore'
import { formatINR } from '../../utils/format'

// Security still to come from this resident, taken here in full or in part.
export function SecurityBox({ due, open: startOpen = false }) {
  const refresh = useRefreshMoney()
  const qc = useQueryClient()
  const [open, setOpen] = useState(startOpen)
  const [money, setMoney] = useState({ ...noMoney(), amount: String(due.security) })
  const amount = Number(money.amount)
  const save = useMutation({
    mutationFn: () => onboardingApi.collectDeposit(due.tenantId, moneyBody(money)),
    onSuccess: () => {
      toast.success(`${formatINR(amount)} security received from ${due.name}.`)
      for (const key of ['deposit', 'deposits', 'onboarding']) qc.invalidateQueries({ queryKey: [key] })
      refresh()
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  return (
    <section className="rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-800">Security still to come: <strong className="text-danger">{formatINR(due.security)}</strong></p>
        {due.canCollect && !open ? <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>Collect security</Button> : null}
      </div>
      {due.canCollect && open ? (
        <form className="mt-3 grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
          <MoneyFields label="Security received (₹)" value={money} onChange={setMoney} required expected={due.security} />
          {amount > due.security ? <p className="text-sm text-danger" role="alert">Only {formatINR(due.security)} of the security is left to collect.</p> : null}
          <div className="flex justify-end"><Button type="submit" className="w-full sm:w-auto" loading={save.isPending} disabled={!(amount > 0) || amount > due.security}>Save security</Button></div>
        </form>
      ) : null}
    </section>
  )
}
