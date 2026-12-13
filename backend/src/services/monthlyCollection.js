import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'

// A month's collection is the rent paid for that month's bills (whenever the money came) plus the security
// deposit received in that month. Used by the dashboard and the reports, so they always agree.
const id = (value) => String(value?._id || value)

// Security deposit money received, one entry per receipt. A deposit without receipts counts once, on its own date.
const securityEntries = (deposits) =>
  deposits.flatMap((d) => (d.receipts?.length
    ? d.receipts.map((r) => ({ property: id(d.property), amount: r.amount, receivedOn: r.receivedOn }))
    : [{ property: id(d.property), amount: d.amount, receivedOn: d.receivedOn }]))

// months: ['2026-11', '2026-12']. Returns Map(month -> { rent, security, total, byProperty: Map(property -> total) }).
export const collectionForMonths = async ({ organization, propertyIds, months }) => {
  const scope = { organization, property: { $in: propertyIds } }
  const bills = await RentDue.find({ ...scope, billingMonth: { $in: months } }).select('billingMonth').lean()
  const monthOfBill = new Map(bills.map((b) => [id(b), b.billingMonth]))
  const [payments, deposits] = await Promise.all([
    bills.length ? Payment.find({ ...scope, status: 'VERIFIED', rentDue: { $in: bills.map((b) => b._id) } }).select('property amount rentDue').lean() : [],
    Deposit.find(scope).select('property amount receivedOn receipts').lean(),
  ])
  const result = new Map(months.map((m) => [m, { rent: 0, security: 0, total: 0, byProperty: new Map(), rentByProperty: new Map(), securityByProperty: new Map() }]))
  const add = (month, kind, property, amount) => {
    const row = result.get(month)
    if (!row) return
    row[kind] += amount
    row.total += amount
    row.byProperty.set(property, (row.byProperty.get(property) || 0) + amount)
    const split = kind === 'rent' ? row.rentByProperty : row.securityByProperty
    split.set(property, (split.get(property) || 0) + amount)
  }
  for (const p of payments) add(monthOfBill.get(id(p.rentDue)), 'rent', id(p.property), p.amount)
  for (const s of securityEntries(deposits)) add(String(s.receivedOn).slice(0, 7), 'security', s.property, s.amount)
  return result
}
