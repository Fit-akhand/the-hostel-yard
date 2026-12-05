// Demo data for the newer features: prices, bank details, online reservations, quick bookings, advance rent for a chosen
// month, 1st / 7th / 15th rent cycles, security received this month, an edited payment and an extension request.
// Everything is made up and belongs to the demo organisation. A step that cannot run is skipped and reported.
import AdvanceRent from '../src/models/AdvanceRent.js'
import Booking from '../src/models/Booking.js'
import Deposit from '../src/models/Deposit.js'
import ExtensionRequest from '../src/models/ExtensionRequest.js'
import Payment from '../src/models/Payment.js'
import PaymentSettings from '../src/models/PaymentSettings.js'
import Property from '../src/models/Property.js'
import PropertyListing from '../src/models/PropertyListing.js'
import RentDue from '../src/models/RentDue.js'
import RentPlan from '../src/models/RentPlan.js'
import Reservation from '../src/models/Reservation.js'
import Room from '../src/models/Room.js'
import User from '../src/models/User.js'
import { recordAdvance } from '../src/services/advanceService.js'
import { createBooking } from '../src/services/bookingService.js'
import { askForExtension } from '../src/services/extensionService.js'
import { correctPayment } from '../src/services/paymentCorrectionService.js'
import { addDays, todayInIndia } from '../src/utils/passRules.js'

export const seedNewFeatures = async ({ org, owner, props, allTenants, demoTenant }) => {
  const stats = {}
  const skipped = []
  const step = async (name, work) => {
    try { stats[name] = await work() } catch (error) { skipped.push(`${name}: ${error.message}`) }
  }
  const today = todayInIndia()
  const thisMonth = today.slice(0, 7)
  const nextMonth = addDays(`${thisMonth}-01`, 32).slice(0, 7)
  const scope = { organization: org._id }

  // Prices and facilities: a price for each property, and a higher one for single rooms.
  await step('priced', async () => {
    let n = 0
    for (const p of props) {
      const rents = allTenants.filter((x) => String(x.prop._id) === String(p._id)).map((x) => x.rent)
      const base = Math.min(...rents)
      await Property.updateOne({ _id: p._id }, { $set: { pricing: { monthlyRent: base, deposit: base }, facilities: ['Wi-Fi', 'Food included', 'Laundry', 'CCTV', 'Power backup', 'Housekeeping'] } })
      await Room.updateMany({ property: p._id, type: 'SINGLE' }, { $set: { pricing: { monthlyRent: base + 1500, deposit: base + 1500 }, facilities: ['AC'] } })
      n += 1
    }
    return n
  })

  // Obviously made-up bank details, next to the demo UPI ID.
  await step('bankDetails', async () => (await PaymentSettings.updateMany(scope, { $set: { bank: { holder: 'Sample Hostel Pvt Ltd (demo)', accountNumber: '000011112222', ifsc: 'DEMO0000001', bankName: 'Sample Bank' } } })).modifiedCount)

  // Online reservation: open on the listed properties, with a few people waiting to be checked.
  await step('reservations', async () => {
    await PropertyListing.updateMany(scope, { $set: { 'reservation.enabled': true, 'reservation.tokenAmount': 2000, 'reservation.refundRules': 'Full refund if you cancel 7 days before the move-in date. After that, half is kept. (Demo)' } })
    const first = props[0]
    const rows = [
      ['Aman Chauhan', '9000090001', 'MALE', 'DOUBLE', 'PENDING'],
      ['Rohit Bisht', '9000090002', 'MALE', 'SINGLE', 'PENDING'],
      ['Mohit Anand', '9000090003', 'MALE', 'TRIPLE', 'REJECTED'],
    ]
    for (const [i, [name, phone, gender, sharing, status]] of rows.entries()) {
      await Reservation.create({
        ...scope, property: first._id, name, phone, gender, sharing, moveInDate: new Date(`${addDays(today, 6 + i)}T00:00:00.000Z`), amount: 2000,
        refundRules: 'Full refund if you cancel 7 days before the move-in date. (Demo)', utr: `52012000${100 + i}`, status,
        ...(status === 'REJECTED' ? { rejectReason: 'The money was not in the account.', decidedByName: owner.name, decidedAt: new Date() } : {}),
      })
    }
    return rows.length
  })

  // Quick bookings: only a name and a number, the rest is filled in later.
  await step('quickBookings', async () => {
    let n = 0
    for (const [name, phone] of [['Quick Guest One', '9000090011'], ['Quick Guest Two', '9000090012']]) {
      await createBooking({ user: owner, data: { propertyId: String(props[0]._id), name, phone, expectedMoveInDate: new Date(`${addDays(today, 3)}T00:00:00.000Z`) } })
      n += 1
    }
    return n
  })

  // Rent cycles: some residents are billed from the 1st, some from the 15th, the rest from the 7th.
  await step('rentCycles', async () => {
    let n = 0
    for (const [i, x] of allTenants.entries()) {
      const day = i % 4 === 0 ? 1 : i % 4 === 1 ? 15 : 7
      if (day === 7) continue
      await RentPlan.updateOne({ _id: x.plan._id }, { $set: { dueDay: day } })
      const [y, m] = thisMonth.split('-').map(Number)
      await RentDue.updateMany({ tenant: x.t._id, billingMonth: thisMonth, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } }, { $set: { dueDate: new Date(Date.UTC(y, m - 1, day)) } })
      n += 1
    }
    return n
  })

  // Security received this month, so the month's collection shows rent and security together.
  await step('securityThisMonth', async () => {
    const mine = await Deposit.find(scope).limit(6)
    for (const d of mine) {
      const receivedOn = `${thisMonth}-0${2 + (mine.indexOf(d) % 5)}`
      await Deposit.updateOne({ _id: d._id }, { $set: { receivedOn, method: 'UPI', receipts: [{ amount: d.amount, method: 'UPI', reference: `DEMOSEC${mine.indexOf(d)}`, receivedOn, recordedBy: owner._id, recordedByName: owner.name }] } })
    }
    return mine.length
  })

  // Advance rent: one for next month, one for this month (it pays an open bill at once), one for a later month.
  await step('advances', async () => {
    const open = await RentDue.find({ ...scope, billingMonth: thisMonth, status: { $in: ['PENDING', 'OVERDUE'] }, tenant: { $ne: demoTenant?.t?._id } }).limit(3).lean()
    const plans = [[nextMonth, 'UPI'], [thisMonth, 'CASH'], [addDays(`${thisMonth}-01`, 64).slice(0, 7), 'UPI']]
    let n = 0
    for (const [i, due] of open.entries()) {
      const [forMonth, method] = plans[i]
      await recordAdvance({ user: owner, tenantId: due.tenant, data: { amount: due.amount, method, reference: method === 'UPI' ? `DEMOADV${i}` : undefined, receivedOn: today, forMonth, note: 'Demo advance' } })
      n += 1
    }
    return n
  })

  // One payment put right, so the edit history shows.
  await step('editedPayment', async () => {
    const pay = await Payment.findOne({ ...scope, status: 'VERIFIED', method: 'CASH', amount: { $gt: 1000 } }).sort({ paymentDate: -1 })
    if (!pay) throw new Error('no cash payment found')
    await correctPayment({ user: owner, paymentId: pay._id, reason: 'Only part of it was received', amount: pay.amount - 500 })
    return 1
  })

  // The demo resident asks to stay longer.
  await step('extensionRequest', async () => {
    const user = await User.findOne({ organization: org._id, role: 'TENANT' })
    if (!user) throw new Error('no demo resident')
    await askForExtension(user, { months: 6, message: 'I would like to stay on for six more months.' })
    return 1
  })

  if (skipped.length) console.log('Skipped in the new-feature demo data:', skipped)
  return { newFeatures: stats, skippedNewFeatures: skipped.length }
}
