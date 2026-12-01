import mongoose from 'mongoose'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import { createError, isOwner, startOfDay } from './access.js'
import { applyAdvancesFor } from './advanceService.js'
import { DEPOSIT_NOTE } from './depositService.js'
import { referenceUsedElsewhere } from './transactionReferences.js'

// Puts a wrongly entered rent payment right. The month's rent is recalculated in the same step, and what
// the payment was before is kept. Only the owner may do this, because it changes money already recorded.

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const snapshot = (p) => ({ amount: p.amount, method: p.method, paymentDate: p.paymentDate, transactionReference: p.transactionReference || null, status: p.status })

export const statusFor = ({ amount, paidAmount, dueDate }, today = new Date()) => {
  if (paidAmount >= amount) return 'PAID'
  if (new Date(dueDate) < startOfDay(today)) return 'OVERDUE'
  return paidAmount > 0 ? 'PARTIAL' : 'PENDING'
}

// `change` is { remove: true } or the new { amount, method, paymentDate, transactionReference }.
const apply = async ({ user, paymentId, reason, change }) => {
  if (!isOwner(user)) throw createError('Only the owner can change a recorded payment.', 403)
  const session = await mongoose.startSession()
  try {
    let saved = null
    await session.withTransaction(async () => {
      const payment = await Payment.findOne({ _id: paymentId, organization: user.organization }).session(session)
      if (!payment) throw createError('Payment not found.', 404)
      if (payment.status === 'REJECTED') throw createError('This payment was already removed or rejected.', 409)
      // Money paid online, taken from an advance or moved from a deposit has its own record, which would no longer agree.
      if (payment.method === 'ADVANCE') throw createError('This rent was paid from an advance, so it cannot be changed here.', 409)
      if (payment.method === 'ONLINE' || payment.notes === DEPOSIT_NOTE) throw createError('This payment was adjusted or made online, so it cannot be changed here.', 409)
      const due = await RentDue.findOne({ _id: payment.rentDue, organization: user.organization }).session(session)
      if (!due) throw createError('The rent month of this payment was not found.', 404)

      const before = snapshot(payment)
      const counted = payment.status === 'VERIFIED' ? payment.amount : 0
      const others = due.paidAmount - counted

      if (change.remove) {
        payment.status = 'REJECTED'
        payment.rejectedBy = user._id
        payment.rejectedAt = new Date()
        payment.rejectionReason = `Removed: ${reason}`.slice(0, 500)
      } else {
        const amount = change.amount
        const room = due.amount - others
        if (amount > room) throw createError(`That is more than the rent left for this month (${rupees(room)}).`, 400)
        const method = change.method || payment.method
        const cash = method === 'CASH'
        const reference = cash ? null : (change.transactionReference ?? payment.transactionReference)?.trim()
        if (!cash && !reference) throw createError(method === 'UPI' ? 'Enter the UPI reference.' : 'Enter the transaction number.', 400)
        if (reference && reference !== payment.transactionReference) {
          if (await referenceUsedElsewhere(user.organization, reference)) throw createError('This transaction number has already been used for another payment.', 409)
          if (await Payment.exists({ organization: user.organization, _id: { $ne: payment._id }, transactionReference: reference, status: { $in: ['PENDING', 'VERIFIED'] } }).session(session)) {
            throw createError('A payment with this transaction reference already exists.', 409)
          }
        }
        payment.amount = amount
        payment.method = method
        payment.transactionReference = reference
        if (change.paymentDate) payment.paymentDate = change.paymentDate
        if (JSON.stringify(snapshot(payment)) === JSON.stringify(before)) throw createError('Nothing was changed.', 400)
      }

      payment.corrections = [...(payment.corrections || []), { by: user._id, byName: user.name, reason, removed: Boolean(change.remove), from: before, to: snapshot(payment) }]
      await payment.save({ session })

      if (payment.status !== 'PENDING' || counted) {
        due.paidAmount = others + (payment.status === 'VERIFIED' ? payment.amount : 0)
        if (due.status !== 'CANCELLED') due.status = statusFor(due)
        await due.save({ session })
      }
      saved = payment
    })
    // Rent that is open again can now be paid from money the resident gave in advance.
    await applyAdvancesFor([saved.tenant])
    return saved
  } finally {
    await session.endSession()
  }
}

export const correctPayment = ({ user, paymentId, reason, ...change }) => apply({ user, paymentId, reason, change })
export const removePayment = ({ user, paymentId, reason }) => apply({ user, paymentId, reason, change: { remove: true } })
