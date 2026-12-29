import mongoose from 'mongoose'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { paymentDay } from '../utils/monthRules.js'
import { checkPropertyAccess, createError, isOwner, startOfDay } from './access.js'
import { applyAdvancesFor } from './advanceService.js'
import { DEPOSIT_NOTE } from './depositService.js'
import { assertOpenDays } from './monthLock.js'
import { referenceUsedElsewhere } from './transactionReferences.js'

// Puts a wrongly entered rent payment right. The month's rent is recalculated in the same step, and what
// the payment was before is kept. Only the owner, or a manager who verifies payments for that property, may do this, because it changes money already recorded.

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const snapshot = (p, month = null) => ({ amount: p.amount, method: p.method, paymentDate: p.paymentDate, transactionReference: p.transactionReference || null, status: p.status, rentDue: String(p.rentDue), ...(month ? { month } : {}) })

export const statusFor = ({ amount, paidAmount, dueDate }, today = new Date()) => {
  if (paidAmount >= amount) return 'PAID'
  if (new Date(dueDate) < startOfDay(today)) return 'OVERDUE'
  return paidAmount > 0 ? 'PARTIAL' : 'PENDING'
}

// `change` is { remove: true } or the new { amount, method, paymentDate, transactionReference, rentDueId }. A new rentDueId
// moves the payment to another month of the same resident.
const apply = async ({ user, paymentId, reason, change }) => {
  if (!isOwner(user) && user.role !== 'PROPERTY_MANAGER') throw createError('Only the owner or a manager can change a recorded payment.', 403)
  const session = await mongoose.startSession()
  try {
    let saved = null
    await session.withTransaction(async () => {
      const payment = await Payment.findOne({ _id: paymentId, organization: user.organization }).session(session)
      if (!payment) throw createError('Payment not found.', 404)
      if (!isOwner(user)) await checkPropertyAccess({ user, propertyId: payment.property, permission: PERMISSIONS.VERIFY_PAYMENTS })
      if (payment.status === 'REJECTED') throw createError('This payment was already removed or rejected.', 409)
      // Money paid online, taken from an advance or moved from a deposit has its own record, which would no longer agree.
      if (payment.method === 'ADVANCE') throw createError('This rent was paid from an advance, so it cannot be changed here.', 409)
      if (payment.method === 'ONLINE' || payment.notes?.startsWith(DEPOSIT_NOTE)) throw createError('This payment was adjusted or made online, so it cannot be changed here.', 409)
      const due = await RentDue.findOne({ _id: payment.rentDue, organization: user.organization }).session(session)
      if (!due) throw createError('The rent month of this payment was not found.', 404)

      await assertOpenDays(payment.property, [paymentDay(payment), change.paymentDate])
      const before = snapshot(payment, due.billingMonth)
      let target = due
      const counted = payment.status === 'VERIFIED' ? payment.amount : 0
      const others = due.paidAmount - counted

      if (change.remove) {
        payment.status = 'REJECTED'
        payment.rejectedBy = user._id
        payment.rejectedAt = new Date()
        payment.rejectionReason = `Removed: ${reason}`.slice(0, 500)
      } else {
        const amount = change.amount
        if (change.rentDueId && String(change.rentDueId) !== String(due._id)) {
          target = await RentDue.findOne({ _id: change.rentDueId, organization: user.organization, tenant: payment.tenant }).session(session)
          if (!target) throw createError('That rent month was not found for this resident.', 404)
          if (target.status === 'CANCELLED') throw createError('That rent month was cancelled.', 409)
        }
        const room = target === due ? due.amount - others : target.amount - target.paidAmount
        if (amount > room) throw createError(`That is more than the rent left for this month (${rupees(room)}).`, 400)
        const method = change.method || payment.method
        const cash = method === 'CASH'
        const reference = cash ? null : (change.transactionReference ?? payment.transactionReference)?.trim()
        if (!cash && !reference) throw createError(method === 'UPI' ? 'Enter the UPI reference.' : 'Enter the transaction number.', 400)
        if (reference && reference !== payment.transactionReference) {
          if (await referenceUsedElsewhere(user.organization, reference, payment.tenant)) throw createError('This transaction number has already been used for another payment.', 409)
          if (await Payment.exists({ organization: user.organization, _id: { $ne: payment._id }, tenant: { $ne: payment.tenant }, transactionReference: reference, status: { $in: ['PENDING', 'VERIFIED'] } }).session(session)) {
            throw createError('A payment with this transaction reference already exists.', 409)
          }
        }
        payment.amount = amount
        payment.method = method
        payment.transactionReference = reference
        if (change.paymentDate) payment.paymentDate = change.paymentDate
        if (target !== due) payment.rentDue = target._id
        if (JSON.stringify(snapshot(payment, due.billingMonth)) === JSON.stringify(before)) throw createError('Nothing was changed.', 400)
      }

      payment.corrections = [...(payment.corrections || []), { by: user._id, byName: user.name, reason, removed: Boolean(change.remove), from: before, to: snapshot(payment, target.billingMonth) }]
      await payment.save({ session })

      const settle = async (bill, paid) => {
        bill.paidAmount = paid
        if (bill.status !== 'CANCELLED') bill.status = statusFor(bill)
        await bill.save({ session })
      }
      if (target !== due) {
        // The old month gives the money back, the new month takes it.
        if (counted) await settle(due, others)
        if (payment.status === 'VERIFIED') await settle(target, target.paidAmount + payment.amount)
      } else if (payment.status !== 'PENDING' || counted) {
        await settle(due, others + (payment.status === 'VERIFIED' ? payment.amount : 0))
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
