import mongoose from 'mongoose'

import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { checkPropertyAccess, createError } from './access.js'
import { saveOnce } from './paymentOnce.js'
import { recordPayment, verifyPayment } from './paymentService.js'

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
export const collectMany = async ({ user, tenantId, amount, method, transactionReference, paymentDate, notes, verify = false, idempotencyKey = null }) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization }).select('property status name')
  if (!tenant) throw createError('Resident not found.', 404)
  await checkPropertyAccess({ user, propertyId: tenant.property, permission: PERMISSIONS.COLLECT_RENT })
  if (tenant.status === 'LEFT') throw createError('This resident has moved out.', 400)

  const made = await saveOnce({
    key: idempotencyKey,
    find: async () => {
      // The months of one payment are numbered under its key: key:0, key:1, …
      const found = await Payment.find({ organization: user.organization, idempotencyKey: { $regex: `^${idempotencyKey}:` } }).populate('rentDue', 'billingMonth')
      return found.length ? found.map((p) => ({ payment: p, billingMonth: p.rentDue?.billingMonth })).sort((a, b) => String(a.billingMonth).localeCompare(String(b.billingMonth))) : null
    },
    same: (rows) => rows.reduce((sum, r) => sum + r.payment.amount, 0) === amount && rows.every((r) => r.payment.status !== 'REJECTED' && String(r.payment.tenant) === String(tenant._id) && String(r.payment.recordedBy) === String(user._id)),
    save: () => recordMonths({ user, tenant, amount, method, transactionReference, paymentDate, notes, idempotencyKey }),
  })

  if (verify) {
    for (const { payment } of made) {
      if (payment.status === 'VERIFIED') continue
      await verifyPayment({ user, paymentId: payment._id }).catch(async (error) => {
        // An earlier try may have verified it already.
        if (!(await Payment.exists({ _id: payment._id, status: 'VERIFIED' }))) throw error
      })
    }
  }
  return { payments: made.map(({ payment, billingMonth }) => ({ _id: payment._id, billingMonth, amount: payment.amount })), verified: Boolean(verify) }
}

// All the months are saved together or none of them.
const recordMonths = async ({ user, tenant, amount, method, transactionReference, paymentDate, notes, idempotencyKey }) => {
  const dues = await RentDue.find({ tenant: tenant._id, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
  const waiting = {}
  for (const p of await Payment.find({ tenant: tenant._id, status: 'PENDING' }).select('rentDue amount')) waiting[String(p.rentDue)] = (waiting[String(p.rentDue)] || 0) + p.amount
  const { parts, left } = spreadAmount({ amount, dues, waiting })
  if (!parts.length) throw createError('There is no unpaid rent to put this against.', 409)
  if (left > 0) throw createError(`That is ${rupees(left)} more than all the unpaid rent. Take the extra as advance rent instead.`, 400)

  const session = await mongoose.startSession()
  try {
    return await session.withTransaction(async () => {
      const made = []
      for (const [i, part] of parts.entries()) {
        const payment = await recordPayment({
          user,
          session,
          idempotencyKey: idempotencyKey ? `${idempotencyKey}:${i}` : null,
          paymentData: { rentDueId: String(part.dueId), amount: part.amount, method, transactionReference, paymentDate, notes: notes || (parts.length > 1 ? `One payment of ${rupees(amount)} for ${parts.length} months` : null) },
        })
        made.push({ payment, billingMonth: part.billingMonth })
      }
      return made
    })
  } finally {
    await session.endSession()
  }
}
