import Allocation from '../models/Allocation.js'
import Bed from '../models/Bed.js'
import Deposit from '../models/Deposit.js'
import RentDue from '../models/RentDue.js'
import RentPlan from '../models/RentPlan.js'
import Room from '../models/Room.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { checkPropertyAccess, createError } from './access.js'
import { openBookingForBed } from './bookingHolds.js'
import { localPhone } from './bookingService.js'
import { recordChange } from './changeLogService.js'
import { assertOpenDays } from './monthLock.js'
import { statusFor } from './paymentCorrectionService.js'
import { missingPersonDetails } from '../utils/licenceRules.js'
import { agreementEndDay, rentCycleFor } from '../utils/agreementDates.js'

// The two rent cycles a property uses: rent falls due on the 1st (pay by the 7th) or on the 15th (pay by the 20th).
export const CYCLE_DUE_DAY = { '1-7': 1, '15-20': 15 }

const monthsBetween = (from, to) => {
  const out = []
  let [y, m] = from.split('-').map(Number)
  const [ty, tm] = to.split('-').map(Number)
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return out
}

// Everything that can be wrong, without saving anything. The Excel import shows these before it saves.
export const checkExistingResident = async ({ user, data }) => {
  const bed = await Bed.findOne({ _id: data.bedId, organization: user.organization })
  if (!bed) throw createError('Bed not found.', 404)
  const propertyId = bed.property
  const needed = [PERMISSIONS.ADD_TENANTS, PERMISSIONS.ADD_ALLOCATIONS, PERMISSIONS.ADD_DUES]
  if (data.security) needed.push(PERMISSIONS.COLLECT_RENT)
  for (const permission of needed) await checkPropertyAccess({ user, propertyId, permission })

  const today = todayInIndia()
  const thisMonth = today.slice(0, 7)
  if (data.moveInDate > today) throw createError('The date of shifting cannot be in the future.', 400)
  const billsFrom = data.billsFrom || thisMonth
  if (billsFrom > thisMonth) throw createError('Rent can be counted up to this month only.', 400)
  if (billsFrom < data.moveInDate.slice(0, 7)) throw createError('Rent cannot be counted from before the date of shifting.', 400)
  if (monthsBetween(billsFrom, thisMonth).length > 24) throw createError('That is more than two years of rent. Choose a later month.', 400)
  if (data.security && data.security.receivedOn > today) throw createError('The security cannot be received in the future.', 400)
  if (data.security?.agreed && data.security.agreed < data.security.amount) throw createError('The full security cannot be less than what was received.', 400)

  const room = await Room.findById(bed.room).select('status roomNumber')
  if (room?.status !== 'ACTIVE') throw createError('That room is not in use.', 400)
  if (bed.status !== 'AVAILABLE') throw createError(bed.status === 'OCCUPIED' ? 'That bed is already occupied.' : 'That bed is not in use.', 409)
  if (await openBookingForBed(bed._id)) throw createError('That bed is booked for someone. Move the booking in instead.', 409)

  const name = data.name.trim()
  const phone = localPhone(data.phone)
  const same = await Tenant.findOne({ organization: user.organization, phone: { $in: [phone, `+91${phone}`] }, status: { $ne: 'LEFT' } }).select('name')
  if (same) throw createError(`${same.name} is already a resident with this mobile number.`, 409)

  return { bed, room, propertyId, name, phone, months: monthsBetween(billsFrom, thisMonth) }
}

// Puts a person who already lives in the property on a bed, with the rent cycle they are on, their security and the
// months of rent that are due. Rent they have already paid is entered afterwards, month by month, with the normal
// "Collect rent" screen, so receipts, photos and checks work the same way as everywhere else.
export const addExistingResident = async ({ user, data }) => {
  const { bed, room, propertyId, name, phone, months } = await checkExistingResident({ user, data })

  // With an agreement, every detail the agreement needs must be filled in. Without one, none are asked.
  let kyc, agreementFields = {}
  if (data.agreement) {
    const a = data.agreement
    const details = { fatherName: a.fatherName, motherName: a.motherName, permanentAddress: a.permanentAddress, idType: a.idType, idLast4: a.idLast4 }
    const missing = missingPersonDetails({ name, gender: data.gender, details })
    if (missing.length) throw createError(`Fill in the agreement details first: ${missing.join(', ')}.`, 400)
    if (a.lockInMonths > a.agreementMonths) throw createError('The lock-in period cannot be longer than the agreement.', 400)
    kyc = { details, documents: [] }
    agreementFields = { address: a.permanentAddress, agreementMonths: a.agreementMonths, lockInMonths: a.lockInMonths, agreementEndDate: new Date(agreementEndDay(data.moveInDate, a.agreementMonths)) }
  }

  // The cycle follows the date of shifting unless it was chosen by hand.
  const cycle = data.cycle || rentCycleFor(data.moveInDate).cycle
  const dueDay = CYCLE_DUE_DAY[cycle]
  const owner = { organization: user.organization, property: propertyId }
  const moveIn = new Date(data.moveInDate)
  const undo = []
  try {
    if (data.security) await assertOpenDays(propertyId, [data.security.receivedOn])
    const taken = await Bed.findOneAndUpdate({ _id: bed._id, status: 'AVAILABLE' }, { $set: { status: 'OCCUPIED' } })
    if (!taken) throw createError('That bed has just been taken. Pick another one.', 409)
    undo.push(() => Bed.updateOne({ _id: bed._id }, { $set: { status: 'AVAILABLE' } }))

    const tenant = await Tenant.create({ ...owner, name, phone, gender: data.gender || 'OTHER', moveInDate: moveIn, ...(kyc ? { kyc } : {}), ...agreementFields })
    undo.push(() => Tenant.deleteOne({ _id: tenant._id }))
    const allocation = await Allocation.create({ ...owner, tenant: tenant._id, room: bed.room, bed: bed._id, startDate: moveIn, notes: 'Added as an existing resident' })
    undo.push(() => Allocation.deleteOne({ _id: allocation._id }))
    const plan = await RentPlan.create({ ...owner, tenant: tenant._id, allocation: allocation._id, monthlyRent: data.monthlyRent, dueDay, startDate: moveIn })
    undo.push(() => RentPlan.deleteOne({ _id: plan._id }))

    const bills = []
    for (const billingMonth of months) {
      const [year, month] = billingMonth.split('-').map(Number)
      const bill = { amount: data.monthlyRent, paidAmount: 0, dueDate: new Date(Date.UTC(year, month - 1, dueDay)) }
      bills.push(await RentDue.create({ ...owner, tenant: tenant._id, allocation: allocation._id, rentPlan: plan._id, billingMonth, ...bill, status: statusFor(bill), notes: 'Added with the resident' }))
    }
    undo.push(() => RentDue.deleteMany({ _id: { $in: bills.map((b) => b._id) } }))

    let deposit = null
    if (data.security) {
      const receipt = { amount: data.security.amount, method: data.security.method, reference: data.security.reference || null, receivedOn: data.security.receivedOn, recordedBy: user._id, recordedByName: user.name, note: 'Security received before this app' }
      deposit = await Deposit.create({ ...owner, tenant: tenant._id, amount: data.security.amount, agreedAmount: data.security.agreed || data.security.amount, receivedOn: data.security.receivedOn, method: data.security.method, receipts: [receipt], recordedBy: user._id })
      undo.push(() => Deposit.deleteOne({ _id: deposit._id }))
    }

    await recordChange({
      user, area: 'TENANT', property: propertyId,
      action: `Added ${name} to room ${room.roomNumber}, bed ${bed.bedNumber} as an existing resident (shifted ${data.moveInDate}, ${data.agreement ? `agreement ${data.agreement.agreementMonths} months` : 'no agreement'}, cycle ${cycle.replace('-', ' to ')}, rent ₹${data.monthlyRent}${deposit ? `, security ₹${deposit.amount}${deposit.agreedAmount > deposit.amount ? ` of ₹${deposit.agreedAmount}` : ''}` : ', no security'})`,
    }).catch(() => {})

    return {
      tenantId: tenant._id,
      depositId: deposit?._id || null,
      bills: bills.map((b) => ({ _id: b._id, billingMonth: b.billingMonth, amount: b.amount, status: b.status })),
    }
  } catch (error) {
    for (const step of undo.reverse()) await step().catch((e) => console.error('[existing-resident] undo failed:', e.message))
    throw error
  }
}
