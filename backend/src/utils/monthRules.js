// How a month's money is counted for the accounts. No database here, so it can be tested on its own.
// Every rupee belongs to the month of the day it came in or went out, so it is counted in one month only and a
// closed month does not change when old rent is paid later.
import { addDays, todayInIndia } from './passRules.js'
import { monthRange } from './moneyDates.js'

export const TOKEN_NOTE = 'Booking token'
export const DEPOSIT_NOTE = 'Adjusted from security deposit'

export const dayOf = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayInIndia(new Date(value)))
export const daysOfMonth = (month) => {
  const { start, end } = monthRange(month)
  return { first: dayOf(start), last: addDays(dayOf(end), -1) }
}
const later = (a, b) => (a > b ? a : b)

// A booking token becomes rent on the day of moving in, not on the day it was first given.
export const paymentDay = (p) => (p.notes === TOKEN_NOTE && p.createdAt ? later(dayOf(p.paymentDate), dayOf(p.createdAt)) : dayOf(p.paymentDate))

// Where the money of a rent payment came from. ADVANCE, SECURITY and TOKEN were already with the hostel.
export const wayOf = (p) => (p.method === 'ADVANCE' ? 'ADVANCE' : p.notes?.startsWith(DEPOSIT_NOTE) ? 'SECURITY' : p.notes === TOKEN_NOTE ? 'TOKEN' : pocket(p.method))
const pocket = (method) => ({ CASH: 'CASH', ONLINE: 'RAZORPAY', OTHER: 'OTHER' }[method] || 'BANK')
const HELD_BEFORE = ['ADVANCE', 'SECURITY', 'TOKEN']

// Money held for residents: what came IN, was USED for rent, went BACK or was KEPT by the hostel.
const at = (kind, day, amount, way = null) => ({ kind, day, amount, way })
const real = (events) => events.filter((e) => e.amount && e.day)

export const securityEvents = (d) => {
  const receipts = d.receipts?.length ? d.receipts : [{ amount: d.amount, method: d.method, receivedOn: d.receivedOn }]
  const listed = receipts.reduce((t, r) => t + r.amount, 0)
  const events = receipts.map((r) => {
    const token = r.note === TOKEN_NOTE
    return at('IN', token && r._id?.getTimestamp ? later(r.receivedOn, dayOf(r._id.getTimestamp())) : r.receivedOn, r.amount, token ? 'TOKEN' : pocket(r.method))
  })
  // A security put right by hand: the receipts and the amount no longer agree, and the amount is what is held.
  events.push(at('IN', d.receivedOn, d.amount - listed, pocket(d.method)))
  for (const a of d.adjustments || []) events.push(at('USED', dayOf(a.at), a.amount))
  const s = d.settlement
  if (d.status === 'SETTLED' && s?.settledOn) {
    const rest = d.amount - (d.adjusted || 0)
    events.push(at('USED', s.settledOn, s.rentAdjusted || 0), at('BACK', s.settledOn, s.refundAmount || 0, pocket(s.refundMethod)), at('KEPT', s.settledOn, rest - (s.rentAdjusted || 0) - (s.refundAmount || 0)))
  }
  return real(events)
}
export const advanceEvents = (a) => (a.status !== 'ACTIVE' ? [] : real([
  at('IN', dayOf(a.receivedOn), a.amount, pocket(a.method)),
  ...(a.applications || []).map((u) => at('USED', dayOf(u.at), u.amount)),
  ...(a.refunds || []).map((r) => at('BACK', dayOf(r.at), r.amount, pocket(r.method))),
]))
export const bookingEvents = (b) => {
  const paid = (b.receipts || []).reduce((t, r) => t + r.amount, 0)
  const back = b.refund?.on ? b.refund.amount || 0 : 0
  return real([
    ...(b.receipts || []).map((r) => at('IN', r.receivedOn, r.amount, pocket(r.method))),
    ...(b.status === 'COMPLETED' ? [at('USED', dayOf(b.checkedInAt || b.updatedAt), paid)] : []),
    ...(back ? [at('BACK', b.refund.on, back, pocket(b.refund.method))] : []),
    ...(b.status === 'CANCELLED' ? [at('KEPT', dayOf(b.cancelledAt || b.updatedAt), paid - back)] : []),
  ])
}

const round = (n) => Math.round(n * 100) / 100
const sum = (rows, of = (r) => r.amount) => round(rows.reduce((t, r) => t + of(r), 0))
const grouped = (rows, key, of) => {
  const out = {}
  for (const r of rows) out[key(r)] = round((out[key(r)] || 0) + (of ? of(r) : r.amount))
  return out
}
const balance = (events) => sum(events, (e) => (e.kind === 'IN' ? e.amount : -e.amount))
const potOf = (events, first, last) => {
  const now = events.filter((e) => e.day >= first && e.day <= last)
  const of = (kind) => sum(now.filter((e) => e.kind === kind))
  return { opening: balance(events.filter((e) => e.day < first)), received: of('IN'), used: of('USED'), back: of('BACK'), kept: of('KEPT'), closing: balance(events.filter((e) => e.day <= last)) }
}

// `payments` are the verified ones, each with `billingMonth`. `dues` are this month's bills. `expenses` are active.
export const figuresOf = ({ month, payments = [], dues = [], deposits = [], advances = [], bookings = [], expenses = [], payrolls = [], workers = [] }) => {
  const { first, last } = daysOfMonth(month)
  const inside = (day) => day >= first && day <= last
  const paid = payments.filter((p) => inside(paymentDay(p)))
  const spent = expenses.filter((e) => inside(dayOf(e.expenseDate)))
  const events = { security: deposits.flatMap(securityEvents), advance: advances.flatMap(advanceEvents), booking: bookings.flatMap(bookingEvents) }
  const security = potOf(events.security, first, last)
  const advance = potOf(events.advance, first, last)
  const booking = potOf(events.booking, first, last)
  const bills = dues.filter((d) => d.status !== 'CANCELLED')
  const owed = bills.map((d) => ({ amount: Math.max(0, d.amount - d.paidAmount) }))
  const rent = sum(paid)
  const income = round(rent + security.kept + booking.kept)
  const out = sum(spent)
  const all = Object.values(events).flat().filter((e) => inside(e.day))
  const salary = spent.filter((e) => e.category === 'SALARY')
  return {
    bills: { count: bills.length, asked: sum(bills), received: sum(bills, (d) => d.paidAmount), left: sum(owed), unpaid: owed.filter((o) => o.amount > 0).length },
    rent: {
      total: rent, thisMonth: sum(paid.filter((p) => p.billingMonth === month)), older: sum(paid.filter((p) => p.billingMonth < month)), later: sum(paid.filter((p) => p.billingMonth > month)),
      ways: grouped(paid, wayOf),
    },
    kept: { security: security.kept, booking: booking.kept },
    income,
    spent: { total: out, salary: sum(salary), other: round(out - sum(salary)), categories: Object.entries(grouped(spent, (e) => e.category)).map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total) },
    left: round(income - out),
    security, advance, booking,
    // Money that really moved, by where it went in or out.
    moved: {
      in: grouped([...paid.map((p) => ({ amount: p.amount, way: wayOf(p) })).filter((p) => !HELD_BEFORE.includes(p.way)), ...all.filter((e) => e.kind === 'IN' && e.way !== 'TOKEN')], (e) => e.way),
      out: grouped([...spent.map((e) => ({ amount: e.amount, way: pocket(e.paymentMethod) })), ...all.filter((e) => e.kind === 'BACK')], (e) => e.way),
    },
    salaries: {
      people: payrolls.length, total: sum(payrolls, (p) => p.netPay), paid: sum(payrolls.filter((p) => p.status === 'PAID'), (p) => p.netPay),
      toPay: sum(payrolls.filter((p) => p.status !== 'PAID'), (p) => p.netPay), waiting: payrolls.filter((p) => p.status !== 'PAID').length,
      notMade: workers.filter((w) => !payrolls.some((p) => String(p.employee?._id || p.employee) === String(w._id))).length,
    },
  }
}

// What must stay the same after a month is sent. Rent of its bills may still come in later, so that is not here.
const FIXED = {
  RENT: (f) => f.rent.total, KEPT: (f) => round(f.kept.security + f.kept.booking), SPENT: (f) => f.spent.total,
  SECURITY: (f) => f.security.closing, ADVANCE: (f) => f.advance.closing, BOOKING: (f) => f.booking.closing,
}
export const changedSince = (saved, now) =>
  Object.entries(FIXED).filter(([, of]) => of(saved) !== of(now)).map(([kind, of]) => ({ kind, before: of(saved), now: of(now) }))
