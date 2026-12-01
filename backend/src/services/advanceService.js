import mongoose from 'mongoose'

import AdvanceRent from '../models/AdvanceRent.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { advanceBalance, planAdvanceUse } from '../utils/advanceRules.js'
import { todayInIndia } from '../utils/passRules.js'
import { checkPropertyAccess, createError, isOwner, notifyTenantInApp, tenantForUser } from './access.js'
import { nextReceiptNumber } from './receiptNumber.js'
import { referenceUsedElsewhere } from './transactionReferences.js'

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`

// Pays open rent from a resident's advance. All in one transaction: if two things happen at once, MongoDB
// retries one of them with fresh figures, so the same money is never used twice.
export const applyAdvance = async (tenantId) => {
  if (!(await AdvanceRent.exists({ tenant: tenantId, status: 'ACTIVE', $expr: { $gt: [{ $subtract: ['$amount', { $add: ['$used', '$refunded'] }] }, 0] } }))) return 0
  const session = await mongoose.startSession()
  try {
    let applied = 0
    await session.withTransaction(async () => {
      applied = 0
      const advances = await AdvanceRent.find({ tenant: tenantId, status: 'ACTIVE' }).sort({ receivedOn: 1, createdAt: 1 }).session(session)
      const dues = await RentDue.find({ tenant: tenantId, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } }).session(session)
      const waiting = new Set((await Payment.find({ tenant: tenantId, status: 'PENDING' }).select('rentDue').session(session)).map((p) => String(p.rentDue)))
      for (const { advance, due, amount } of planAdvanceUse({ advances, dues, waiting })) {
        const [payment] = await Payment.create([{
          organization: advance.organization, property: due.property, tenant: due.tenant, rentDue: due._id,
          amount, method: 'ADVANCE', status: 'VERIFIED', paymentDate: new Date(), transactionReference: advance.receiptNumber,
          notes: `From advance ${advance.receiptNumber}`, recordedBy: advance.takenBy, verifiedBy: advance.takenBy, verifiedAt: new Date(),
          receiptNumber: await nextReceiptNumber(advance.organization, session),
        }], { session })
        advance.used += amount
        advance.applications.push({ due: due._id, billingMonth: due.billingMonth, amount, payment: payment._id })
        due.paidAmount += amount
        due.status = due.paidAmount >= due.amount ? 'PAID' : 'PARTIAL'
        applied += amount
      }
      // Touching every advance makes a second run at the same moment collide and retry.
      for (const document of [...advances, ...dues]) if (document.isModified()) await document.save({ session })
    })
    return applied
  } finally {
    await session.endSession()
  }
}

// Used after new rent is raised. A failure is logged and picked up by the next daily run.
export const applyAdvancesFor = async (tenantIds) => {
  const ids = [...new Set(tenantIds.map(String))]
  if (!ids.length) return 0
  const holders = await AdvanceRent.distinct('tenant', { tenant: { $in: ids }, status: 'ACTIVE' })
  let total = 0
  for (const tenant of holders) {
    try {
      total += await applyAdvance(tenant)
    } catch (error) {
      console.error('[advance] could not use an advance:', error.message)
    }
  }
  return total
}

export const applyAllAdvances = async (organization) => applyAdvancesFor(await AdvanceRent.distinct('tenant', { organization, status: 'ACTIVE' }))

const view = (advance) => {
  const doc = advance.toObject ? advance.toObject() : advance
  return { ...doc, balance: advanceBalance(doc) }
}
const summary = (advances) => ({
  balance: advances.reduce((sum, a) => sum + a.balance, 0),
  months: [...new Set(advances.flatMap((a) => a.applications.map((x) => x.billingMonth)))].sort(),
  advances,
})

// The owner, or a manager who may verify payments for the property. Staff never handle advances.
const mayHandle = async (user, propertyId) => {
  if (isOwner(user)) return
  if (user.role !== 'PROPERTY_MANAGER') throw createError('Only the owner or a manager who verifies payments can handle advance rent.', 403)
  await checkPropertyAccess({ user, propertyId, permission: PERMISSIONS.VERIFY_PAYMENTS })
}

const findTenant = async (user, tenantId) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization })
  if (!tenant) throw createError('Resident not found.', 404)
  await mayHandle(user, tenant.property)
  return tenant
}

const findAdvance = async (user, id) => {
  const advance = await AdvanceRent.findOne({ _id: id, organization: user.organization })
  if (!advance) throw createError('Advance not found.', 404)
  await mayHandle(user, advance.property)
  return advance
}

const listFor = async (tenantId) => summary((await AdvanceRent.find({ tenant: tenantId }).sort({ receivedOn: -1, createdAt: -1 }).lean()).map(view))

export const listTenantAdvances = async ({ user, tenantId }) => {
  await findTenant(user, tenantId)
  return listFor(tenantId)
}

export const listMyAdvances = async (user) => {
  const tenant = await tenantForUser(user)
  const { balance, months, advances } = await listFor(tenant._id)
  // The resident sees their money, not the team's notes.
  return {
    balance, months,
    advances: advances.filter((a) => a.status === 'ACTIVE').map((a) => ({
      _id: a._id, amount: a.amount, method: a.method, receivedOn: a.receivedOn, receiptNumber: a.receiptNumber, balance: a.balance,
      applications: a.applications.map(({ billingMonth, amount }) => ({ billingMonth, amount })),
      refunds: a.refunds.map(({ amount, method, at }) => ({ amount, method, at })),
    })),
  }
}

export const recordAdvance = async ({ user, tenantId, data }) => {
  const tenant = await findTenant(user, tenantId)
  if (tenant.status === 'LEFT') throw createError('This resident has moved out.', 400)
  if (data.receivedOn > todayInIndia()) throw createError('The date cannot be in the future.', 400)
  const reference = data.reference?.trim().toUpperCase() || null
  if (data.method !== 'CASH' && !reference) throw createError('Enter the transaction number.', 400)
  if (reference && data.method !== 'CASH') {
    const used = (await referenceUsedElsewhere(user.organization, reference)) ||
      (await Payment.exists({ organization: user.organization, transactionReference: reference, status: { $in: ['PENDING', 'VERIFIED'] } }))
    if (used) throw createError('This transaction number is already recorded.', 409)
  }
  // The same money entered twice in a hurry.
  const repeat = await AdvanceRent.exists({ tenant: tenant._id, amount: data.amount, method: data.method, status: 'ACTIVE', createdAt: { $gte: new Date(Date.now() - 60 * 1000) } })
  if (repeat) throw createError('This advance was just saved. Check the list before saving it again.', 409)

  const advance = await AdvanceRent.create({
    organization: tenant.organization, property: tenant.property, tenant: tenant._id,
    amount: data.amount, method: data.method, receivedOn: new Date(data.receivedOn), reference, note: data.note || '',
    receiptNumber: await nextReceiptNumber(tenant.organization), takenBy: user._id, takenByName: user.name,
  })
  await applyAdvancesFor([tenant._id])
  notifyTenantInApp({ tenant, type: 'PAYMENT_VERIFIED', title: 'Advance rent received', message: `${rupees(data.amount)} received as advance rent. Receipt ${advance.receiptNumber}.`, data: { advanceId: advance._id } })
  return listFor(tenant._id)
}

export const refundAdvance = async ({ user, id, data }) => {
  const advance = await findAdvance(user, id)
  const entry = { amount: data.amount, method: data.method, reference: data.reference || null, note: data.note || '', by: user._id, byName: user.name, at: new Date() }
  // Succeeds only while that much is still unused.
  const saved = await AdvanceRent.findOneAndUpdate(
    { _id: advance._id, status: 'ACTIVE', $expr: { $gte: [{ $subtract: ['$amount', { $add: ['$used', '$refunded'] }] }, data.amount] } },
    { $inc: { refunded: data.amount }, $push: { refunds: entry } },
    { returnDocument: 'after' }
  )
  if (!saved) throw createError('That is more than the money left in this advance.', 409)
  return listFor(advance.tenant)
}

export const cancelAdvance = async ({ user, id, reason }) => {
  if (!isOwner(user)) throw createError('Only the owner can cancel an advance entry.', 403)
  const advance = await findAdvance(user, id)
  const saved = await AdvanceRent.findOneAndUpdate(
    { _id: advance._id, status: 'ACTIVE', used: 0, refunded: 0 },
    { $set: { status: 'CANCELLED', cancelledBy: user._id, cancelledByName: user.name, cancelledAt: new Date(), cancelReason: reason } },
    { returnDocument: 'after' }
  )
  if (!saved) throw createError('Only an entry whose money is completely unused can be cancelled.', 409)
  return listFor(advance.tenant)
}
