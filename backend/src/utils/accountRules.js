// The rules the accountant's checks follow. No database here, so they can be tested on their own.
import { addDays, todayInIndia } from './passRules.js'

// From this amount on a bill is expected.
export const BILL_FROM = 500

// The accountant's work starts on this day. Expenses from before it can be looked at, not checked or asked about.
export const accountsFrom = () => process.env.ACCOUNTS_FROM || '2027-01-01'

// Cash is counted every week, and once more on the last day of a month.
const COUNT_EVERY_DAYS = 7
export const isCountDue = (lastDay, today) =>
  !lastDay || lastDay <= addDays(today, -COUNT_EVERY_DAYS) || (addDays(today, 1).endsWith('-01') && lastDay !== today)

const ONLINE = ['UPI', 'BANK_TRANSFER', 'CARD']
const dayOf = (e) => todayInIndia(new Date(e.expenseDate))
export const viewOnly = (e) => dayOf(e) < accountsFrom()

// What was checked. When any of this changes, the entry has to be checked again. A bill or a transaction number
// added later does not undo a check.
export const versionOf = (e) => [e.amount, e.paymentMethod, dayOf(e), e.category, e.otherType || '', e.paidByName || '', e.status].join('|')

// Things worth a look. A salary from Payroll or a referral reward has no shop bill.
export const flagsOf = (e) => [
  ...(!e.hasBill && !e.receiptUrl && !e.source && e.category !== 'SALARY' && e.amount >= BILL_FROM ? ['NO_BILL'] : []),
  ...(ONLINE.includes(e.paymentMethod) && !e.reference ? ['NO_REFERENCE'] : []),
  ...(!e.paidByName ? ['NO_PAYER'] : []),
]

// Entries of one property with the same day, category and amount: maybe one bill entered twice. Returns their ids.
export const maybeTwice = (expenses) => {
  const groups = new Map()
  for (const e of expenses) {
    const key = [e.property?._id || e.property, dayOf(e), e.category, e.otherType || '', e.amount].join('|')
    groups.set(key, [...(groups.get(key) || []), String(e._id)])
  }
  return new Set([...groups.values()].filter((ids) => ids.length > 1).flat())
}

// The only places an accountant's sign-in may reach. Everything else in the app is closed to them, so a new
// screen is closed until it is added here.
const OPEN = [
  /^\/api\/auth\/(me|logout|refresh)(\/|$)/,
  /^\/api\/accounts(\/|$)/,
  /^\/api\/notifications(\/|$)/,
]
export const accountantMayOpen = (path) => OPEN.some((p) => p.test(String(path).split('?')[0]))
