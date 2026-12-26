import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { inTransaction } from '../utils/transaction.js'
import { checkPropertyAccess, createError } from './access.js'
import { recordChange } from './changeLogService.js'
import { statusFor } from './paymentCorrectionService.js'
import { DEPOSIT_NOTE } from './depositService.js'
import { nextReceiptNumber } from './receiptNumber.js'

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const needNote = (note) => {
  const text = String(note || '').trim()
  if (text.length < 3) throw createError('Write a note saying why.', 400)
  return text
}
const loadDue = async (user, id, permission) => {
  const due = await RentDue.findOne({ _id: id, organization: user.organization })
  if (!due) throw createError('Rent due not found.', 404)
  await checkPropertyAccess({ user, propertyId: due.property, permission })
  if (due.status === 'CANCELLED') throw createError('This month was cancelled.', 409)
  return due
}

// The bill as it is now, inside the transaction. If it is no longer what was checked, the same button was pressed
// twice or a payment came in, so nothing is changed.
const sameDue = async (seen, session) => {
  const due = await RentDue.findById(seen._id).session(session)
  if (!due || due.amount !== seen.amount || due.paidAmount !== seen.paidAmount || due.status !== seen.status || due.adjustments.length !== seen.adjustments.length) {
    throw createError('This month has just changed. Reload and check it before trying again.', 409)
  }
  return due
}

// The same entry by the same person within a minute is a second press, or a retry after the network dropped.
const justSaved = (rows, user, same) => (rows || []).some((r) => String(r.by) === String(user._id) && Date.now() - new Date(r.at).getTime() < 60 * 1000 && same(r))
const REPEATED = 'This was just saved. Reload and check it before saving it again.'

// A discount takes money off a month's rent. An adjustment puts a wrong amount right, up or down.
// Both need a note, and both are kept on the bill so anyone can see how the amount came to be.
export const adjustDue = async ({ user, dueId, kind, amount, note }) => {
  const seen = await loadDue(user, dueId, PERMISSIONS.EDIT_DUES)
  const why = needNote(note)
  const change = kind === 'DISCOUNT' ? -Math.abs(amount) : amount
  if (!change) throw createError('Enter an amount.', 400)
  if (justSaved(seen.adjustments, user, (r) => r.kind === kind && r.change === change && r.note === why)) throw createError(REPEATED, 409)
  const next = seen.amount + change
  if (next < seen.paidAmount) throw createError(`This month already has ${rupees(seen.paidAmount)} paid, so it cannot go below that.`, 400)
  const due = await inTransaction(async (session) => {
    const bill = await sameDue(seen, session)
    bill.adjustments.push({ kind, change, note: why, by: user._id, byName: user.name || '' })
    bill.amount = next
    bill.status = statusFor(bill)
    return bill.save({ session })
  })
  await recordChange({ user, area: 'RENT', property: due.property, action: `${kind === 'DISCOUNT' ? 'Discount' : 'Adjustment'} of ${rupees(Math.abs(change))} ${change < 0 ? 'off' : 'added to'} rent for ${due.billingMonth}. Reason: ${why}` }).catch(() => {})
  return due
}

// Owner or manager only: pay (part of) a month's rent out of the security while the resident still lives here.
export const adjustFromSecurity = async ({ user, dueId, amount, note }) => {
  if (!['BUSINESS_OWNER', 'PROPERTY_MANAGER'].includes(user.role)) throw createError('Only the owner or a manager can adjust the security.', 403)
  const seen = await loadDue(user, dueId, PERMISSIONS.EDIT_DUES)
  const why = needNote(note)
  const deposit = await Deposit.findOne({ tenant: seen.tenant, status: 'HELD' })
  if (!deposit) throw createError('There is no security held for this resident.', 409)
  if (justSaved(deposit.adjustments, user, (r) => r.amount === amount && r.billingMonth === seen.billingMonth && r.note === why)) throw createError(REPEATED, 409)
  const held = deposit.amount - (deposit.adjusted || 0)
  const owed = seen.amount - seen.paidAmount
  if (owed <= 0) throw createError('This month is already paid.', 409)
  if (amount > owed) throw createError(`Only ${rupees(owed)} is pending for this month.`, 400)
  if (amount > held) throw createError(`Only ${rupees(held)} of the security is left.`, 400)
  // The security, the payment and the bill are saved together or not at all.
  const due = await inTransaction(async (session) => {
    const bill = await sameDue(seen, session)
    const taken = await Deposit.findOneAndUpdate(
      { _id: deposit._id, status: 'HELD', amount: deposit.amount, adjusted: deposit.adjusted || 0 },
      { $inc: { adjusted: amount }, $push: { adjustments: { amount, billingMonth: bill.billingMonth, note: why, by: user._id, byName: user.name || '' } } },
      { session }
    )
    if (!taken) throw createError('The security has just changed. Reload and check it before trying again.', 409)
    await Payment.create([{
      organization: bill.organization, property: bill.property, tenant: bill.tenant, rentDue: bill._id, amount,
      method: 'CASH', status: 'VERIFIED', paymentDate: new Date(), notes: `${DEPOSIT_NOTE}. ${why}`,
      recordedBy: user._id, verifiedBy: user._id, verifiedAt: new Date(), receiptNumber: await nextReceiptNumber(bill.organization, session),
    }], { session })
    bill.paidAmount += amount
    bill.status = statusFor(bill)
    return bill.save({ session })
  })
  await recordChange({ user, area: 'RENT', property: due.property, action: `${rupees(amount)} of the security paid ${due.billingMonth} rent. Reason: ${why}` }).catch(() => {})
  return { due, securityLeft: held - amount }
}
