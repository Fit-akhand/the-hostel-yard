import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { changedSince, figuresOf, paymentDay } from '../src/utils/monthRules.js'

const pay = (amount, day, more) => ({ amount, paymentDate: `${day}T06:00:00Z`, method: 'UPI', billingMonth: day.slice(0, 7), ...more })
const spend = (amount, day, more) => ({ amount, expenseDate: `${day}T06:00:00Z`, category: 'MILK', paymentMethod: 'CASH', ...more })
const total = (ways) => Object.values(ways).reduce((t, n) => t + n, 0)

describe('month figures', () => {
  const data = {
    payments: [
      pay(8000, '2027-01-05'), pay(3000, '2027-01-06', { billingMonth: '2026-12', method: 'CASH' }), pay(500, '2027-01-07', { method: 'ONLINE' }),
      pay(1000, '2027-01-08', { method: 'ADVANCE' }), pay(700, '2027-01-20', { method: 'CASH', notes: 'Adjusted from security deposit. Leaving' }),
      pay(400, '2026-12-28', { notes: 'Booking token', createdAt: '2027-01-02T06:00:00Z', billingMonth: '2027-01' }),
      pay(9999, '2027-02-01'),
    ],
    dues: [{ amount: 9000, paidAmount: 8000, status: 'PARTIAL' }, { amount: 5000, paidAmount: 5000, status: 'PAID' }, { amount: 100, paidAmount: 0, status: 'CANCELLED' }],
    deposits: [
      { amount: 5000, receivedOn: '2026-12-01', method: 'CASH', receipts: [], status: 'SETTLED', settlement: { settledOn: '2027-01-20', rentAdjusted: 700, refundAmount: 4000, refundMethod: 'UPI' } },
      { amount: 6000, receivedOn: '2027-01-10', method: 'UPI', status: 'HELD', receipts: [{ amount: 2000, method: 'UPI', receivedOn: '2026-12-31' }, { amount: 4000, method: 'CASH', receivedOn: '2027-01-10' }] },
    ],
    advances: [{ status: 'ACTIVE', amount: 2500, method: 'CASH', receivedOn: '2026-12-30T06:00:00Z', applications: [{ amount: 1000, at: '2027-01-08T06:00:00Z' }], refunds: [{ amount: 200, method: 'CASH', at: '2027-01-09T06:00:00Z' }] }, { status: 'CANCELLED', amount: 900, receivedOn: '2027-01-01T06:00:00Z', method: 'CASH' }],
    bookings: [
      { status: 'COMPLETED', checkedInAt: '2027-01-02T06:00:00Z', receipts: [{ amount: 400, method: 'UPI', receivedOn: '2026-12-28' }] },
      { status: 'CANCELLED', cancelledAt: '2027-01-15T06:00:00Z', receipts: [{ amount: 1000, method: 'UPI', receivedOn: '2027-01-03' }], refund: { amount: 600, method: 'UPI', on: '2027-01-15' } },
    ],
    expenses: [spend(1200, '2027-01-04'), spend(3000, '2027-01-07', { category: 'SALARY', paymentMethod: 'BANK_TRANSFER' }), spend(50, '2026-12-31')],
    payrolls: [{ employee: { _id: 'e1' }, netPay: 3000, status: 'PAID' }, { employee: 'e2', netPay: 2000, status: 'DRAFT' }], workers: [{ _id: 'e1' }, { _id: 'e3' }],
  }
  const f = figuresOf({ month: '2027-01', ...data })

  it('counts each rupee in the month it moved', () => {
    assert.deepEqual(f.rent, { total: 13600, thisMonth: 10600, older: 3000, later: 0, ways: { BANK: 8000, CASH: 3000, RAZORPAY: 500, ADVANCE: 1000, SECURITY: 700, TOKEN: 400 } })
    assert.deepEqual([f.kept, f.income, f.spent.total, f.spent.salary, f.left], [{ security: 300, booking: 400 }, 14300, 4200, 3000, 10100])
    assert.deepEqual(f.bills, { count: 2, asked: 14000, received: 13000, left: 1000, unpaid: 1 })
  })
  it('follows the money held for residents', () => {
    assert.deepEqual(f.security, { opening: 7000, received: 4000, used: 700, back: 4000, kept: 300, closing: 6000 })
    assert.deepEqual(f.advance, { opening: 2500, received: 0, used: 1000, back: 200, kept: 0, closing: 1300 })
    assert.deepEqual(f.booking, { opening: 400, received: 1000, used: 400, back: 600, kept: 400, closing: 0 })
  })
  it('agrees with the money that really moved', () => {
    const held = ['security', 'advance', 'booking'].reduce((t, k) => t + f[k].closing - f[k].opening, 0)
    assert.equal(total(f.moved.in) - total(f.moved.out), f.left + held)
    assert.deepEqual(f.salaries, { people: 2, total: 5000, paid: 3000, toPay: 2000, waiting: 1, notMade: 1 })
  })
  it('starts a month where the last one ended', () => {
    const next = figuresOf({ month: '2027-02', ...data })
    for (const pot of ['security', 'advance', 'booking']) assert.equal(next[pot].opening, f[pot].closing)
    assert.equal(next.rent.total, 9999)
  })
  it('says what changed, but not rent that came later for an old bill', () => {
    assert.deepEqual(changedSince(f, figuresOf({ month: '2027-01', ...data, dues: [] })), [])
    assert.deepEqual(changedSince(f, figuresOf({ month: '2027-01', ...data, expenses: [] })), [{ kind: 'SPENT', before: 4200, now: 0 }])
  })
  it('counts the day in India', () => {
    assert.equal(paymentDay({ paymentDate: '2026-12-31T19:00:00Z' }), '2027-01-01')
    assert.equal(figuresOf({ month: '2027-03' }).left, 0)
  })
})
