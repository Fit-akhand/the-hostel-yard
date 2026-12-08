import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { checkPropertyAccess, createError } from './access.js'
import { createPayment, verifyPayment } from './paymentService.js'

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`

// How one amount is spread over a resident's unpaid months, oldest first. Money already waiting to be verified
// for a month is left out of what that month can still take.
export const spreadAmount = ({ amount, dues, waiting = {} }) => {
  let left = amount
  const parts = []
  for (const due of [...dues].sort((a, b) => a.billingMonth.localeCompare(b.billingMonth))) {
    if (left <= 0) break
    const room = due.amount - due.paidAmount - (waiting[String(due._id)] || 0)
    if (room <= 0) continue
    const take = Math.min(room, left)
    parts.push({ dueId: due._id, billingMonth: due.billingMonth, amount: take })
    left -= take
  }
  return { parts, left }
}

// One amount from a resident (for example three months of rent in one go) goes against the oldest unpaid months.
// Each month gets its own payment and receipt. They all carry the same transaction number, which is allowed
// because it is one transfer, so the bank statement can be matched against their total.
export const collectMany = async ({ user, tenantId, amount, method, transactionReference, paymentDate, notes, verify = false }) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization }).select('property status name')
  if (!tenant) throw createError('Resident not found.', 404)
  await checkPropertyAccess({ user, propertyId: tenant.property, permission: PERMISSIONS.COLLECT_RENT })
  if (tenant.status === 'LEFT') throw createError('This resident has moved out.', 400)

  const dues = await RentDue.find({ tenant: tenant._id, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
  const waiting = {}
  for (const p of await Payment.find({ tenant: tenant._id, status: 'PENDING' }).select('rentDue amount')) waiting[String(p.rentDue)] = (waiting[String(p.rentDue)] || 0) + p.amount
  const { parts, left } = spreadAmount({ amount, dues, waiting })
  if (!parts.length) throw createError('There is no unpaid rent to put this against.', 409)
  if (left > 0) throw createError(`That is ${rupees(left)} more than all the unpaid rent. Take the extra as advance rent instead.`, 400)

  const made = []
  try {
    for (const part of parts) {
      made.push(await createPayment({ user, paymentData: { rentDueId: String(part.dueId), amount: part.amount, method, transactionReference, paymentDate, notes: notes || (parts.length > 1 ? `One payment of ${rupees(amount)} for ${parts.length} months` : null) } }))
    }
  } catch (error) {
    await Payment.deleteMany({ _id: { $in: made.map((p) => p._id) }, status: 'PENDING' })
    throw error
  }
  if (verify) for (const payment of made) await verifyPayment({ user, paymentId: payment._id })
  return { payments: made.map((p, i) => ({ _id: p._id, billingMonth: parts[i].billingMonth, amount: p.amount })), verified: Boolean(verify) }
}
