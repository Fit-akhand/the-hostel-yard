// The Excel file of one month for the CA.
import { downloadXlsx } from '../../utils/xlsx'
import { expenseWords } from '../../utils/expenses'
import { formatDate } from '../../utils/format'
import { monthLabel } from '../../utils/dates'

export const WAY = { CASH: 'Cash', BANK: 'UPI, bank or card', RAZORPAY: 'Razorpay', OTHER: 'Other', ADVANCE: 'From advance rent', SECURITY: 'From security', TOKEN: 'From booking money' }
export const STATUS = { OPEN: ['Not sent', 'neutral'], SENT: ['Waiting for approval', 'warning'], CLOSED: ['Closed', 'success'] }
const POT = { SECURITY: 'Security', ADVANCE: 'Advance rent', BOOKING: 'Booking money' }
const MOVE = { IN: 'Received', USED: 'Used for rent', BACK: 'Given back', KEPT: 'Kept by the hostel' }
const words = (value) => (value === 'UPI' ? 'UPI' : expenseWords(value))
const total = (rows, key = 'amount') => rows.reduce((t, r) => t + (r[key] || 0), 0)

export const monthSheets = (d) => {
  const places = d.properties
  const line = (label, of) => { const values = places.map((p) => of(p.figures)); return [label, ...values, ...(places.length > 1 ? [values.reduce((t, v) => t + v, 0)] : [])] }
  const title = (label) => [label]
  const pot = (label, key) => [title(label), line('Held when the month began', (f) => f[key].opening), line('Received', (f) => f[key].received), line(key === 'booking' ? 'Moved to rent or security' : 'Used for rent', (f) => f[key].used), line('Given back', (f) => f[key].back), ...(key === 'advance' ? [] : [line('Kept by the hostel', (f) => f[key].kept)]), line('Held when the month ended', (f) => f[key].closing), []]
  const categories = [...new Set(places.flatMap((p) => p.figures.spent.categories.map((c) => c.category)))]
  const ways = (side) => ['CASH', 'BANK', 'RAZORPAY', 'OTHER'].filter((w) => places.some((p) => p.figures.moved[side][w]))
  return [
    { name: 'Summary', rows: [
      [monthLabel(d.month), ...places.map((p) => p.name), ...(places.length > 1 ? ['Total'] : [])],
      ['Status', ...places.map((p) => STATUS[p.status][0])], [],
      title('Income and expenses (₹)'),
      line('Rent received in the month', (f) => f.rent.total), line('Security kept', (f) => f.kept.security), line('Booking money kept', (f) => f.kept.booking), line('Total income', (f) => f.income),
      ...categories.map((c) => line(words(c), (f) => f.spent.categories.find((x) => x.category === c)?.total || 0)),
      line('Total expenses', (f) => f.spent.total), line('Left', (f) => f.left), [],
      title('Rent bills of the month'), line('Asked', (f) => f.bills.asked), line('Received so far', (f) => f.bills.received), line('Still to come', (f) => f.bills.left), [],
      ...pot('Security of residents', 'security'), ...pot('Advance rent', 'advance'), ...pot('Booking money', 'booking'),
      title('Money that came in'), ...ways('in').map((w) => line(WAY[w], (f) => f.moved.in[w] || 0)), [],
      title('Money that went out'), ...ways('out').map((w) => line(WAY[w], (f) => f.moved.out[w] || 0)),
    ] },
    { name: 'Rent received', rows: [['Date', 'Property', 'Resident', 'Rent of', 'How', 'Transaction number', 'Receipt', 'Amount (₹)'],
      ...d.rent.map((r) => [formatDate(r.day), r.property, r.name, monthLabel(r.billingMonth), WAY[r.way], r.reference, r.receipt, r.amount]), ['', '', '', '', '', '', 'Total', total(d.rent)]] },
    { name: 'Rent bills', rows: [['Property', 'Room', 'Resident', 'Asked (₹)', 'Received (₹)', 'Left (₹)'],
      ...d.bills.map((b) => [b.property, b.room, b.name, b.asked, b.received, b.left]), ['', '', 'Total', total(d.bills, 'asked'), total(d.bills, 'received'), total(d.bills, 'left')]] },
    { name: 'Expenses', rows: [['Date', 'Property', 'Category', 'Paid to / where', 'Description', 'Method', 'Transaction number', 'Paid by', 'Bill', 'Amount (₹)'],
      ...d.expenses.map((e) => [formatDate(e.day), e.property, e.type || words(e.category), e.paidTo, e.description, words(e.method), e.reference, e.paidBy, e.bill ? 'Yes' : 'No', e.amount]), ['', '', '', '', '', '', '', '', 'Total', total(d.expenses)]] },
    { name: 'Salaries', rows: [['Property', 'Employee', 'Work', 'Salary (₹)', 'Bonus (₹)', 'Deductions (₹)', 'Advance taken back (₹)', 'To pay (₹)', 'Paid on', 'Method', 'Transaction number'],
      ...d.salaries.map((s) => [s.property, s.name, s.work, s.gross, s.bonus, s.deductions, s.advance, s.net, s.paidOn ? formatDate(s.paidOn) : 'Not paid', words(s.method), s.reference]), ['', '', '', '', '', '', 'Total', total(d.salaries, 'net')]] },
    { name: 'Security and advance', rows: [['Date', 'Property', 'Resident', 'Kind', 'What', 'How', 'Amount (₹)'],
      ...d.held.map((h) => [formatDate(h.day), h.property, h.name, POT[h.pot], h.pot === 'BOOKING' && h.kind === 'USED' ? 'Moved to rent or security' : MOVE[h.kind], WAY[h.way] || '', h.amount])] },
    { name: 'Held at month end', rows: [['Property', 'Resident', 'Kind', 'Held (₹)'],
      ...d.balances.map((b) => [b.property, b.name, POT[b.pot], b.amount]), ['', '', 'Total', total(d.balances)]] },
  ]
}
export const saveMonth = (data) => downloadXlsx(`accounts-${data.month}`, monthSheets(data))
