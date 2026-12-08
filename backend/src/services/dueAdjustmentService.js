import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import { PERMISSIONS } from '../constants/permissions.js'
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

// A discount takes money off a month's rent. An adjustment puts a wrong amount right, up or down.
// Both need a note, and both are kept on the bill so anyone can see how the amount came to be.
export const adjustDue = async ({ user, dueId, kind, amount, note }) => {
  const due = await loadDue(user, dueId, PERMISSIONS.EDIT_DUES)
  const why = needNote(note)
  const change = kind === 'DISCOUNT' ? -Math.abs(amount) : amount
  if (!change) throw createError('Enter an amount.', 400)
  const next = due.amount + change
  if (next < due.paidAmount) throw createError(`This month already has ${rupees(due.paidAmount)} paid, so it cannot go below that.`, 400)
  due.adjustments.push({ kind, change, note: why, by: user._id, byName: user.name || '' })
  due.amount = next
  due.status = statusFor(due)
  await due.save()
  await recordChange({ user, area: 'RENT', property: due.property, action: `${kind === 'DISCOUNT' ? 'Discount' : 'Adjustment'} of ${rupees(Math.abs(change))} ${change < 0 ? 'off' : 'added to'} rent for ${due.billingMonth}. Reason: ${why}` }).catch(() => {})
  return due
}

// Owner or manager only: pay (part of) a month's rent out of the security while the resident still lives here.
export const adjustFromSecurity = async ({ user, dueId, amount, note }) => {
  if (!['BUSINESS_OWNER', 'PROPERTY_MANAGER'].includes(user.role)) throw createError('Only the owner or a manager can adjust the security.', 403)
  const due = await loadDue(user, dueId, PERMISSIONS.EDIT_DUES)
  const why = needNote(note)
  const deposit = await Deposit.findOne({ tenant: due.tenant, status: 'HELD' })
  if (!deposit) throw createError('There is no security held for this resident.', 409)
  const held = deposit.amount - (deposit.adjusted || 0)
  const owed = due.amount - due.paidAmount
  if (owed <= 0) throw createError('This month is already paid.', 409)
  if (amount > owed) throw createError(`Only ${rupees(owed)} is pending for this month.`, 400)
  if (amount > held) throw createError(`Only ${rupees(held)} of the security is left.`, 400)
  // Taken from the deposit first, so a failure later never pays the rent twice.
  const taken = await Deposit.findOneAndUpdate(
    { _id: deposit._id, status: 'HELD', adjusted: deposit.adjusted || 0 },
    { $inc: { adjusted: amount }, $push: { adjustments: { amount, billingMonth: due.billingMonth, note: why, by: user._id, byName: user.name || '' } } }
  )
  if (!taken) throw createError('The security has just changed. Please try again.', 409)
  await Payment.create({
    organization: due.organization, property: due.property, tenant: due.tenant, rentDue: due._id, amount,
    method: 'CASH', status: 'VERIFIED', paymentDate: new Date(), notes: `${DEPOSIT_NOTE}. ${why}`,
    recordedBy: user._id, verifiedBy: user._id, verifiedAt: new Date(), receiptNumber: await nextReceiptNumber(due.organization),
  })
  due.paidAmount += amount
  due.status = statusFor(due)
  await due.save()
  await recordChange({ user, area: 'RENT', property: due.property, action: `${rupees(amount)} of the security paid ${due.billingMonth} rent. Reason: ${why}` }).catch(() => {})
  return { due, securityLeft: held - amount }
}
