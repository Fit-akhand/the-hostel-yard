import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { rentApi } from '../../services/apis'
import { Button, Field, Input, Select } from '../ui'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'
import { formatINR } from '../../utils/format'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'

export const mayChangeRent = (user) => can(user, PERMISSIONS.ADD_DUES)

// 1st, 2nd, 3rd, 4th ... 21st, 22nd.
export const dayWord = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`

// Change a resident's monthly rent and the day their rent cycle starts.
export function RentPlanModal({ tenant, onClose }) {
  const qc = useQueryClient()
  const plans = useQuery({ queryKey: ['rent-plans', { tenantId: tenant._id }], queryFn: () => rentApi.plans({ tenantId: tenant._id }) })
  const plan = asArray(plans.data).find((p) => p.status === 'ACTIVE')
  const [form, setForm] = useState(null)
  const values = form || { rent: plan ? String(plan.monthlyRent) : '', day: String(plan?.dueDay || 1), bills: true }
  const set = (patch) => setForm({ ...values, ...patch })

  const save = useMutation({
    mutationFn: () => rentApi.saveTenantPlan(tenant._id, { monthlyRent: Number(values.rent), dueDay: Number(values.day), updateBills: values.bills }),
    onSuccess: (done) => {
      toast.success(`Rent saved.${done?.billsChanged ? ` ${done.billsChanged} unpaid bill${done.billsChanged === 1 ? '' : 's'} updated.` : ''}${done?.billsSkipped?.length ? ` Not changed: ${done.billsSkipped.join('; ')}.` : ''}`)
      for (const key of ['rent-plans', 'rent-dues', 'collectable', 'tenant', 'tenants', 'dashboard', 'payments', 'report']) qc.invalidateQueries({ queryKey: [key] })
      onClose()
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const ready = Number(values.rent) >= 1 && Number(values.day) >= 1

  return (
    <Modal
      open
      title={`Rent of ${tenant.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={!ready || plans.isLoading} onClick={() => save.mutate()}>Save rent</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm text-ink-600">
          {plan ? `Now ${formatINR(plan.monthlyRent)} a month, cycle starts on the ${dayWord(plan.dueDay)}.` : plans.isLoading ? 'Loading…' : 'This resident has no rent plan yet. Saving makes one.'}
        </p>
        <Field label="Monthly rent (₹)" required>
          <Input type="number" inputMode="numeric" min="1" step="any" value={values.rent} onChange={(e) => set({ rent: e.target.value })} autoFocus />
        </Field>
        <Field label="Rent cycle starts on" required hint="The day of the month the rent falls due, for example the 1st or the 15th.">
          <Select value={values.day} onChange={(e) => set({ day: e.target.value })}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{dayWord(d)} of every month</option>)}
          </Select>
        </Field>
        <label className="flex items-start gap-3 text-sm text-ink-800">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={values.bills} onChange={(e) => set({ bills: e.target.checked })} />
          <span>Also change the unpaid bills of this month and later. Earlier months and paid bills stay as they are.</span>
        </label>
      </div>
    </Modal>
  )
}
