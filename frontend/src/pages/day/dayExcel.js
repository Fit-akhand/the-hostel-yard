// The Excel file of one day at one property.
import { downloadXlsx } from '../../utils/xlsx'
import { expenseWords } from '../../utils/expenses'
import { formatDate, formatDateTime } from '../../utils/format'
import { monthLabel } from '../../utils/dates'

export const KIND = { RENT: 'Rent', SECURITY: 'Security', ADVANCE: 'Advance rent', BOOKING: 'Booking money' }
export const WAY = { CASH: 'Cash', ONLINE: 'Online', OTHER: 'Other' }
export const SIDE = { in: 'Collection', back: 'Given back', spent: 'Expenses' }
export const WHAT = { NEW: 'New', CONFIRMED: 'Confirmed', CANCELLED: 'Cancelled' }
export const SOURCE = { WALK_IN: 'Walk-in', PHONE: 'Phone call', WHATSAPP: 'WhatsApp', REFERRAL: 'Referral', WEBSITE: 'Public page', OTHER: 'Other' }
export const OUTCOME = { PLANNED: 'Planned', LIKED: 'Liked it', THINKING: 'Thinking', NOT_LIKED: 'Did not like', NO_SHOW: 'Did not come' }
export const words = (value) => (value === 'UPI' ? 'UPI' : expenseWords(value))
export const kindText = (r) => `${KIND[r.kind]}${r.billingMonth ? ` of ${monthLabel(r.billingMonth)}` : ''}`

const total = (rows) => rows.reduce((t, r) => t + r.amount, 0)
const ways = (f) => [f.CASH, f.ONLINE, f.OTHER, f.total]

export const daySheets = (d) => {
  const { close, cash, figures: f, bookings: b } = d
  const counted = close?.cash
  return [
    { name: 'Summary', rows: [
      [d.property.name, formatDate(d.day)],
      ['Day', close ? `Closed by ${close.byName}, ${formatDateTime(close.at)}` : 'Not closed'],
      ...(close?.note ? [['Note', close.note]] : []), [],
      ['(₹)', 'Cash', 'Online', 'Other', 'Total'],
      ...Object.entries(SIDE).filter(([side]) => f[side]).map(([side, label]) => [label, ...ways(f[side])]),
      ...(d.waiting.length ? [[], ['Not verified yet (not in the collection)', '', '', '', total(d.waiting)]] : []),
      ...(b ? [[], ['New bookings', b.counts.made], ['Confirmed', b.counts.confirmed], ['Cancelled', b.counts.cancelled], ['New enquiries', b.counts.enquiries], ['Visits', b.counts.visits]] : []),
      ...(counted ? [[], [`Cash of ${close.byName} (₹)`], ['Should be in hand', counted.expected], ['Counted', counted.counted], ['Difference', counted.difference], ...(counted.reason ? [['Why', counted.reason]] : [])]
        : cash ? [[], ['Your cash (₹)'], ['Should be in hand', cash.expected]] : []),
    ] },
    ...(d.collection ? [{ name: 'Collection', rows: [['What', 'Name', 'Room', 'How', 'Transaction number', 'Entered by', 'State', 'Amount (₹)'],
      ...d.collection.map((r) => [kindText(r), r.name, r.room, r.method ? words(r.method) : WAY[r.way], r.reference || '', r.by || '', 'Received', r.amount]),
      ['', '', '', '', '', '', 'Total received', total(d.collection)],
      ...d.waiting.map((r) => [kindText(r), r.name, r.room, words(r.method), r.reference, r.by, 'Not verified', r.amount]),
      ...d.back.map((r) => [`${KIND[r.kind]} given back`, r.name, '', WAY[r.way], '', '', 'Given back', -r.amount])] }] : []),
    ...(d.expenses ? [{ name: 'Expenses', rows: [['Category', 'Paid to / where', 'Description', 'Method', 'Transaction number', 'Paid by', 'Bill', 'Amount (₹)'],
      ...d.expenses.map((e) => [e.type || words(e.category), e.paidTo, e.description, words(e.method), e.reference, e.paidBy, e.bill ? 'Yes' : 'No', e.amount]), ['', '', '', '', '', '', 'Total', total(d.expenses)]] }] : []),
    ...(b ? [{ name: 'Bookings', rows: [['What', 'Name', 'Room', 'Moves in', 'Rent (₹)', 'Booking money paid (₹)', 'Entered by', 'Why cancelled'],
      ...b.rows.map((r) => [r.what.map((w) => WHAT[w]).join(', '), r.name, r.room, formatDate(r.moveIn), r.rent, r.paid, r.by, r.reason]), [],
      ['Enquiries and visits', 'Name', 'Room', 'Details'],
      ...b.enquiries.map((e) => ['New enquiry', e.name, '', SOURCE[e.source] || '']), ...b.visits.map((v) => ['Visit', v.name, v.room, OUTCOME[v.outcome] || ''])] }] : []),
  ]
}
export const saveDay = (d) => downloadXlsx(`day-${d.property.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${d.day}`, daySheets(d))
