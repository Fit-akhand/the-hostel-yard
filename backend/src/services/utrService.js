import AdvanceRent from '../models/AdvanceRent.js'
import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import Tenant from '../models/Tenant.js'
import { createError } from './access.js'

// Everything recorded under one transaction number, added up. The owner compares the total with the bank statement.
export const utrSummary = async ({ user, reference }) => {
  const value = String(reference || '').trim()
  if (value.length < 4) throw createError('Enter the transaction number.', 400)
  const forms = [...new Set([value, value.toUpperCase()])]
  const organization = user.organization
  const [payments, advances, deposits] = await Promise.all([
    Payment.find({ organization, transactionReference: { $in: forms }, status: { $in: ['PENDING', 'VERIFIED'] } }).select('tenant amount status rentDue paymentDate').populate('rentDue', 'billingMonth').lean(),
    AdvanceRent.find({ organization, reference: { $in: forms }, status: 'ACTIVE' }).select('tenant amount receivedOn').lean(),
    Deposit.find({ organization, 'receipts.reference': { $in: forms } }).select('tenant receipts').lean(),
  ])
  const parts = [
    ...payments.map((p) => ({ tenant: p.tenant, kind: 'Rent', label: p.rentDue?.billingMonth || '', amount: p.amount, status: p.status })),
    ...advances.map((a) => ({ tenant: a.tenant, kind: 'Advance rent', label: '', amount: a.amount, status: 'VERIFIED' })),
    ...deposits.flatMap((d) => d.receipts.filter((r) => forms.includes(r.reference)).map((r) => ({ tenant: d.tenant, kind: 'Security', label: '', amount: r.amount, status: 'VERIFIED' }))),
  ]
  const names = new Map((await Tenant.find({ _id: { $in: parts.map((p) => p.tenant) }, organization }).select('name').lean()).map((t) => [String(t._id), t.name]))
  const rows = parts.map((p) => ({ ...p, tenant: names.get(String(p.tenant)) || '' }))
  return { reference: value, total: rows.reduce((t, p) => t + p.amount, 0), parts: rows }
}
