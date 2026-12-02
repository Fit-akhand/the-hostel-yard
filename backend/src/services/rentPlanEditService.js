import mongoose from 'mongoose'
import Allocation from '../models/Allocation.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import RentPlan from '../models/RentPlan.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { checkPropertyAccess, createError } from './access.js'
import { applyAdvancesFor } from './advanceService.js'
import { recordChange } from './changeLogService.js'
import { statusFor } from './paymentCorrectionService.js'

const OPEN = ['PENDING', 'PARTIAL', 'OVERDUE']
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`

// Changes a resident's monthly rent and the day of the month their rent cycle starts (the day it falls due).
// A resident without a rent plan gets one. With `updateBills`, unpaid bills of this month and later follow the
// change; older months are never touched.
export const saveTenantRentPlan = async ({ user, tenantId, data }) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization })
  if (!tenant) throw createError('Resident not found.', 404)
  if (tenant.status === 'LEFT') throw createError('This resident has moved out.', 409)
  await checkPropertyAccess({ user, propertyId: tenant.property, permission: PERMISSIONS.ADD_DUES })

  const { monthlyRent, dueDay, updateBills } = data
  const thisMonth = todayInIndia().slice(0, 7)
  const session = await mongoose.startSession()
  try {
    let result = null
    await session.withTransaction(async () => {
      let plan = await RentPlan.findOne({ tenant: tenant._id, status: 'ACTIVE' }).session(session)
      const before = plan ? { rent: plan.monthlyRent, day: plan.dueDay } : null
      if (plan && before.rent === monthlyRent && before.day === dueDay) throw createError('Nothing was changed.', 400)
      if (!plan) {
        const allocation = await Allocation.findOne({ tenant: tenant._id, status: 'ACTIVE' }).session(session)
        if (!allocation) throw createError('Give this resident a bed first.', 409)
        plan = new RentPlan({ organization: tenant.organization, property: allocation.property, tenant: tenant._id, allocation: allocation._id, startDate: new Date(`${todayInIndia()}T00:00:00.000Z`) })
      }
      plan.monthlyRent = monthlyRent
      plan.dueDay = dueDay
      await plan.save({ session })

      let changed = 0
      const skipped = []
      if (updateBills) {
        const bills = await RentDue.find({ tenant: tenant._id, billingMonth: { $gte: thisMonth }, status: { $in: OPEN } }).session(session)
        const waiting = new Set((await Payment.find({ tenant: tenant._id, status: 'PENDING' }).select('rentDue').session(session)).map((p) => String(p.rentDue)))
        for (const bill of bills) {
          const [year, month] = bill.billingMonth.split('-').map(Number)
          if (!before || before.day !== dueDay) bill.dueDate = new Date(Date.UTC(year, month - 1, dueDay))
          if (!before || before.rent !== monthlyRent) {
            const amount = monthlyRent + (bill.lateFee || 0)
            if (waiting.has(String(bill._id))) { skipped.push(`${bill.billingMonth}: a payment is waiting to be checked`); continue }
            if (bill.paidAmount > amount) { skipped.push(`${bill.billingMonth}: ${rupees(bill.paidAmount)} is already paid, more than the new rent`); continue }
            bill.amount = amount
          }
          bill.status = statusFor(bill)
          await bill.save({ session })
          changed += 1
        }
      }
      await recordChange({
        user, area: 'PRICE', property: tenant.property,
        action: `Changed rent plan of ${tenant.name}: ${before ? `${rupees(before.rent)}, cycle from day ${before.day}` : 'no plan'} → ${rupees(monthlyRent)}, cycle from day ${dueDay}${updateBills ? `; ${changed} unpaid bill${changed === 1 ? '' : 's'} updated` : ''}`,
      })
      result = { plan: plan.toObject(), billsChanged: changed, billsSkipped: skipped }
    })
    await applyAdvancesFor([tenant._id])
    return result
  } finally {
    await session.endSession()
  }
}
