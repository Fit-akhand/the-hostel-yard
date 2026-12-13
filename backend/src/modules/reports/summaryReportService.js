// One report screen: who has paid, whose papers and agreements are in order, and how money and beds stand.
// Each section covers only the properties where this user holds the matching permission.
import AdvanceRent from '../../models/AdvanceRent.js'
import Booking from '../../models/Booking.js'
import Allocation from '../../models/Allocation.js'
import { advanceBalance } from '../../utils/advanceRules.js'
import { collectionForMonths } from '../../services/monthlyCollection.js'
import Complaint from '../../models/Complaint.js'
import Deposit from '../../models/Deposit.js'
import { getRoomMap } from '../../services/roomMapService.js'
import Enquiry from '../../models/Enquiry.js'
import Expense from '../../models/Expense.js'
import Payment from '../../models/Payment.js'
import Property from '../../models/Property.js'
import RentDue from '../../models/RentDue.js'
import SignedDocument from '../../models/SignedDocument.js'
import Tenant from '../../models/Tenant.js'
import '../../models/Bed.js'
import '../../models/Room.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { accessiblePropertyIds, createError } from '../../services/access.js'
import { currentMonth, monthRange } from '../../utils/moneyDates.js'
import { addDays, todayInIndia } from '../../utils/passRules.js'

const id = (value) => String(value?._id || value)
const count = (rows, key) => rows.reduce((totals, row) => ({ ...totals, [row[key]]: (totals[row[key]] || 0) + 1 }), {})
const day = (value) => todayInIndia(new Date(value))

// The months up to and including `month`, oldest first.
export const monthsUpTo = (month, size = 6) => {
  const [year, number] = month.split('-').map(Number)
  return Array.from({ length: size }, (_, i) => new Date(Date.UTC(year, number - size + i, 1)).toISOString().slice(0, 7))
}

// How late an overdue bill is, in whole days after its due date.
export const lateGroupFor = (days) => (days <= 7 ? 'D1_7' : days <= 30 ? 'D8_30' : 'D30_PLUS')
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5)

export const rentState = ({ amount, paid, overdue }) => (paid >= amount ? 'PAID' : overdue ? 'OVERDUE' : paid > 0 ? 'PARTIAL' : 'UNPAID')

export const endingGroupFor = (end, today) => {
  if (!end) return 'NO_DATE'
  if (end < today) return 'ENDED'
  if (end <= addDays(today, 30)) return 'IN_30'
  if (end <= addDays(today, 60)) return 'IN_60'
  return 'LATER'
}

export const getSummaryReport = async ({ user, propertyId = null, month = currentMonth() }) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  const scopeFor = async (permission) => {
    const allowed = await accessiblePropertyIds(user, permission)
    return propertyId ? allowed.filter((p) => id(p) === String(propertyId)) : allowed
  }
  if (propertyId && !(await scopeFor(null)).length) throw createError('You are not authorized to access this property.', 403)

  const [tenantIds, paperIds, dueIds, payIds, expenseIds, complaintIds, bookingIds] = await Promise.all([
    scopeFor(PERMISSIONS.VIEW_TENANTS),
    scopeFor([PERMISSIONS.VIEW_TENANTS, PERMISSIONS.VIEW_DOCUMENTS]),
    scopeFor([PERMISSIONS.VIEW_DUES, PERMISSIONS.VIEW_PAYMENTS]),
    scopeFor(PERMISSIONS.VIEW_PAYMENTS),
    scopeFor(PERMISSIONS.VIEW_EXPENSES),
    scopeFor(PERMISSIONS.VIEW_COMPLAINTS),
    scopeFor([PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS]),
  ])
  const scoped = (ids) => ({ organization: user.organization, property: { $in: ids } })
  const today = todayInIndia()
  const properties = await Property.find({ organization: user.organization }).select('name').lean()
  const propertyName = new Map(properties.map((p) => [id(p), p.name]))

  const everyone = [...new Set([...tenantIds, ...paperIds, ...dueIds].map(id))]
  // Only people living here now, plus anyone billed for the month, so old residents are not read every time.
  const billed = dueIds.length ? await RentDue.distinct('tenant', { ...scoped(dueIds), billingMonth: month, status: { $ne: 'CANCELLED' } }) : []
  const [tenants, stays] = await Promise.all([
    Tenant.find({ ...scoped(everyone), $or: [{ status: { $in: ['ACTIVE', 'NOTICE_PERIOD'] } }, { _id: { $in: billed } }] }).select('name phone property status moveInDate agreementEndDate kyc.status kyc.documents.kind kyc.police.status').lean(),
    Allocation.find({ ...scoped(everyone), status: 'ACTIVE' }).select('tenant room bed').populate('room', 'roomNumber').populate('bed', 'bedNumber').lean(),
  ])
  const place = new Map(stays.map((a) => [id(a.tenant), a.room && a.bed ? `${a.room.roomNumber} · ${a.bed.bedNumber}` : null]))
  const tenantById = new Map(tenants.map((t) => [id(t), t]))
  const living = (ids) => {
    const allowed = new Set(ids.map(id))
    return tenants.filter((t) => allowed.has(id(t.property)) && ['ACTIVE', 'NOTICE_PERIOD'].includes(t.status))
  }
  const who = (tenantId) => {
    const t = tenantById.get(id(tenantId))
    return { tenantId: id(tenantId), name: t?.name || 'Resident', phone: t?.phone || null, property: propertyName.get(id(t?.property)) || null, place: place.get(id(tenantId)) || null }
  }

  // ── Rent: who has paid for the month ───────────────
  let rent = null
  if (dueIds.length) {
    const dues = await RentDue.find({ ...scoped(dueIds), billingMonth: month, status: { $ne: 'CANCELLED' } }).select('tenant amount paidAmount dueDate status').lean()
    const rows = dues.map((d) => {
      const state = rentState({ amount: d.amount, paid: d.paidAmount, overdue: d.status === 'OVERDUE' || day(d.dueDate) < today })
      const daysLate = state === 'OVERDUE' ? Math.max(1, daysBetween(day(d.dueDate), today)) : 0
      return { ...who(d.tenant), propertyId: id(tenantById.get(id(d.tenant))?.property), amount: d.amount, paid: d.paidAmount, balance: Math.max(0, d.amount - d.paidAmount), dueDate: d.dueDate, state, daysLate, late: daysLate ? lateGroupFor(daysLate) : null }
    })
    const billed = new Set(rows.map((r) => r.tenantId))
    // Living there but with no rent raised for the month.
    for (const t of living(dueIds)) if (!billed.has(id(t))) rows.push({ ...who(t._id), amount: 0, paid: 0, balance: 0, dueDate: null, state: 'NOT_BILLED' })
    const total = (key) => rows.reduce((sum, r) => sum + r[key], 0)
    // For a month with no rent at all, the latest month that has some.
    const lastMonth = dues.length ? null : await RentDue.findOne({ ...scoped(dueIds), billingMonth: { $ne: month, $lte: currentMonth() }, status: { $ne: 'CANCELLED' } }).sort({ billingMonth: -1 }).select('billingMonth').lean()
    // The month before, to compare with.
    const before = monthsUpTo(month, 2)[0]
    const earlier = await RentDue.find({ ...scoped(dueIds), billingMonth: before, status: { $ne: 'CANCELLED' } }).select('amount paidAmount').lean()
    const previous = { month: before, billed: earlier.reduce((s, d) => s + d.amount, 0), collected: earlier.reduce((s, d) => s + d.paidAmount, 0) }
    // Each property's share, when more than one is shown.
    const byProperty = Object.values(rows.reduce((all, r) => {
      const key = r.property || '—'
      const row = all[key] || { name: key, billed: 0, collected: 0, pending: 0, overdue: 0 }
      row.billed += r.amount; row.collected += r.paid; row.pending += r.balance; if (r.state === 'OVERDUE') row.overdue += 1
      return { ...all, [key]: row }
    }, {})).sort((a, b) => a.name.localeCompare(b.name))
    const lateRows = rows.filter((r) => r.late)
    rent = { hasRent: dues.length > 0, lastRentMonth: lastMonth?.billingMonth || null, counts: count(rows, 'state'), late: { counts: count(lateRows, 'late'), amounts: lateRows.reduce((all, r) => ({ ...all, [r.late]: (all[r.late] || 0) + r.balance }), {}) }, billed: total('amount'), collected: total('paid'), pending: total('balance'), previous, byProperty, rows: rows.sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name)) }
  }

  // ── Papers ─────────────────────────────────────────
  let documents = null
  if (paperIds.length) {
    const rows = living(paperIds).map((t) => {
      const kinds = new Set((t.kyc?.documents || []).map((d) => d.kind))
      return { ...who(t._id), state: t.kyc?.status || 'NOT_STARTED', photo: kinds.has('PHOTO'), idProof: kinds.has('ID_FRONT'), police: t.kyc?.police?.status || 'NOT_STARTED' }
    })
    documents = { total: rows.length, counts: count(rows, 'state'), police: count(rows, 'police'), noPhoto: rows.filter((r) => !r.photo).length, noId: rows.filter((r) => !r.idProof).length, rows: rows.sort((a, b) => a.name.localeCompare(b.name)) }
  }

  // ── Agreements ─────────────────────────────────────
  let agreements = null
  if (tenantIds.length) {
    const residents = living(tenantIds)
    const signed = await SignedDocument.find({ organization: user.organization, tenant: { $in: residents.map((t) => t._id) }, kind: 'AGREEMENT', status: { $ne: 'CANCELLED' } }).select('tenant status createdAt').sort({ createdAt: 1 }).lean()
    const latest = new Map()
    for (const doc of signed) if (latest.get(id(doc.tenant)) !== 'COMPLETED') latest.set(id(doc.tenant), doc.status)
    const STATE = { COMPLETED: 'SIGNED', TENANT_SIGNED: 'AWAITING_COUNTERSIGN', SENT: 'AWAITING_RESIDENT', DRAFT: 'NOT_MADE' }
    const rows = residents.map((t) => {
      const end = t.agreementEndDate ? day(t.agreementEndDate) : null
      return { ...who(t._id), state: STATE[latest.get(id(t))] || 'NOT_MADE', endDate: end, ending: endingGroupFor(end, today) }
    })
    agreements = { total: rows.length, counts: count(rows, 'state'), ending: count(rows, 'ending'), rows: rows.sort((a, b) => (a.endDate || '9999').localeCompare(b.endDate || '9999')) }
  }

  // ── Money over six months ──────────────────────────
  const months = monthsUpTo(month)
  const range = { $gte: monthRange(months[0]).start, $lt: monthRange(month).end }
  const [payments, expenses] = await Promise.all([
    payIds.length ? Payment.find({ ...scoped(payIds), status: 'VERIFIED', paymentDate: range }).select('amount method paymentDate').lean() : [],
    expenseIds.length ? Expense.find({ ...scoped(expenseIds), status: 'ACTIVE', expenseDate: range }).select('amount category expenseDate property').lean() : [],
  ])
  // A month's collection: the rent paid for its bills plus the security received in it.
  const monthly = payIds.length ? await collectionForMonths({ organization: user.organization, propertyIds: payIds, months }) : null
  const inMonth = (rows, key, m) => rows.filter((r) => day(r[key]).startsWith(m))
  const sum = (rows) => rows.reduce((total, r) => total + r.amount, 0)
  const grouped = (rows, key) => Object.entries(rows.reduce((totals, r) => ({ ...totals, [r[key]]: (totals[r[key]] || 0) + r.amount }), {})).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount)
  // Rent taken in advance: received, used and given back in the month, and what is still held.
  const advances = payIds.length ? await AdvanceRent.find({ ...scoped(payIds), status: 'ACTIVE' }).select('amount used refunded receivedOn applications refunds status').lean() : []
  const inThisMonth = (rows, key) => rows.filter((r) => day(r[key]).startsWith(month)).reduce((total, r) => total + r.amount, 0)
  const advance = advances.length
    ? {
        received: inThisMonth(advances, 'receivedOn'),
        used: inThisMonth(advances.flatMap((a) => a.applications), 'at'),
        refunded: inThisMonth(advances.flatMap((a) => a.refunds), 'at'),
        held: advances.reduce((total, a) => total + advanceBalance(a), 0),
      }
    : null
  const money = payIds.length || expenseIds.length
    ? {
        advance,
        months: months.map((m) => ({ month: m, ...(payIds.length ? { collection: monthly.get(m).total, rent: monthly.get(m).rent, security: monthly.get(m).security } : {}), ...(expenseIds.length ? { expenses: sum(inMonth(expenses, 'expenseDate', m)) } : {}) })),
        byCategory: grouped(inMonth(expenses, 'expenseDate', month), 'category'),
        byMethod: grouped(inMonth(payments, 'paymentDate', month), 'method'),
        // Each property's rent, security and spending for the month.
        byProperty: [...new Set([...payIds, ...expenseIds].map(id))].map((p) => ({
          name: propertyName.get(p) || '—',
          ...(payIds.length ? { rent: monthly.get(month).rentByProperty?.get(p) || 0, security: monthly.get(month).securityByProperty?.get(p) || 0 } : {}),
          ...(expenseIds.length ? { expenses: sum(inMonth(expenses, 'expenseDate', month).filter((e) => id(e.property) === p)) } : {}),
        })).sort((a, b) => a.name.localeCompare(b.name)),
      }
    : null

  // ── Complaints and the way from lead to resident ───
  const { start, end } = monthRange(month)
  const [complaintRows, leads] = await Promise.all([
    complaintIds.length ? Complaint.find(scoped(complaintIds)).select('status category').lean() : [],
    bookingIds.length ? Enquiry.find({ ...scoped(bookingIds), deletedAt: null, createdAt: { $gte: start, $lt: end } }).select('name phone source status visits createdAt property').lean() : [],
  ])
  const complaints = complaintIds.length
    ? { total: complaintRows.length, byStatus: count(complaintRows, 'status'), byCategory: count(complaintRows.filter((c) => !['RESOLVED', 'CLOSED', 'CANCELLED'].includes(c.status)), 'category') }
    : null
  // Bookings and move-ins that happened this month, whenever the lead first came in.
  const [bookedInMonth, movedInMonth] = bookingIds.length
    ? await Promise.all([
        Booking.countDocuments({ ...scoped(bookingIds), createdAt: { $gte: start, $lt: end }, status: { $nin: ['CANCELLED', 'EXPIRED'] } }),
        Tenant.countDocuments({ ...scoped(bookingIds), moveInDate: { $gte: start, $lt: end } }),
      ])
    : [0, 0]
  const funnel = bookingIds.length
    ? {
        happened: { booked: bookedInMonth, movedIn: movedInMonth },
        rows: leads.map((l) => ({ name: l.name, phone: l.phone, source: l.source, status: l.status, property: propertyName.get(id(l.property)) || '', createdOn: day(l.createdAt) })).sort((a, b) => b.createdOn.localeCompare(a.createdOn)),
        leads: leads.length,
        visited: leads.filter((l) => l.visits?.some((v) => !['PLANNED', 'NO_SHOW'].includes(v.outcome)) || ['VISITED', 'BOOKED', 'CONVERTED'].includes(l.status)).length,
        booked: leads.filter((l) => ['BOOKED', 'CONVERTED'].includes(l.status)).length,
        movedIn: leads.filter((l) => l.status === 'CONVERTED').length,
        lost: leads.filter((l) => l.status === 'LOST').length,
      }
    : null

  // ── Beds and security held ─────────────────────────
  let beds = null
  const roomIds = await scopeFor(PERMISSIONS.VIEW_ROOMS)
  if (roomIds.length) {
    const map = await getRoomMap({ user, propertyId }).catch(() => null)
    if (map) {
      const STATES = ['OCCUPIED', 'VACATING', 'BOOKED', 'VACANT', 'MAINTENANCE']
      const rows = map.properties.map((p) => {
        const counts = Object.fromEntries(STATES.map((s) => [s, 0]))
        for (const floor of p.floors) for (const room of floor.rooms) for (const bed of room.beds) if (bed.state in counts) counts[bed.state] += 1
        const total = STATES.reduce((s, k) => s + counts[k], 0)
        return { name: p.name, ...counts, total }
      })
      const totals = Object.fromEntries(['OCCUPIED', 'VACATING', 'BOOKED', 'VACANT', 'MAINTENANCE', 'total'].map((k) => [k, rows.reduce((s, r) => s + r[k], 0)]))
      beds = { totals, byProperty: rows }
    }
  }
  let deposits = null
  if (payIds.length) {
    const held = await Deposit.find({ ...scoped(payIds), status: 'HELD' }).select('property amount adjusted agreedAmount').lean()
    const left = (d) => Math.max(0, d.amount - (d.adjusted || 0))
    const toCome = (d) => Math.max(0, (d.agreedAmount || d.amount) - d.amount)
    deposits = {
      residents: held.length,
      held: held.reduce((s, d) => s + left(d), 0),
      usedForRent: held.reduce((s, d) => s + (d.adjusted || 0), 0),
      stillToReceive: held.reduce((s, d) => s + toCome(d), 0),
      byProperty: [...new Set(held.map((d) => id(d.property)))].map((p) => ({ name: propertyName.get(p) || '—', held: held.filter((d) => id(d.property) === p).reduce((s, d) => s + left(d), 0), stillToReceive: held.filter((d) => id(d.property) === p).reduce((s, d) => s + toCome(d), 0) })).sort((a, b) => a.name.localeCompare(b.name)),
    }
  }

  return { today, month, rent, documents, agreements, money, complaints, funnel, beds, deposits }
}
