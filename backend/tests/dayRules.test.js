import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { cashAtEnd, dayChanges, dayMoney } from '../src/utils/dayRules.js'

const day = '2026-12-10'
const at = (d, time = '10:00:00') => new Date(`${d}T${time}+05:30`)
const paid = (more) => ({ status: 'VERIFIED', method: 'CASH', amount: 100, paymentDate: at(day), ...more })

describe('one day', () => {
  it('counts only money that came in that day, by the calendar in India', () => {
    const { figures, waiting, collection } = dayMoney({ day, payments: [
      paid(), paid({ method: 'UPI', amount: 200 }), paid({ method: 'ONLINE', amount: 50 }),
      paid({ paymentDate: at(day, '00:10:00'), amount: 7 }), paid({ paymentDate: at('2026-12-11', '00:10:00'), amount: 1000 }),
      paid({ method: 'ADVANCE', amount: 500 }), paid({ notes: 'Adjusted from security deposit', amount: 600 }), paid({ notes: 'Booking token', createdAt: at(day), amount: 700 }),
      paid({ status: 'PENDING', amount: 90 }),
    ] })
    assert.deepEqual(figures.in, { total: 357, CASH: 107, ONLINE: 250, OTHER: 0 })
    assert.equal(collection.length, 4)
    assert.deepEqual(waiting.map((w) => w.amount), [90])
  })
  it('adds security, advance and booking money, and keeps what was given back apart', () => {
    const { figures } = dayMoney({ day,
      deposits: [{ amount: 5000, receivedOn: '2026-12-01', method: 'CASH', receipts: [{ amount: 3000, method: 'CASH', receivedOn: '2026-12-01' }, { amount: 2000, method: 'UPI', receivedOn: day }], status: 'SETTLED', settlement: { settledOn: day, refundAmount: 4000, refundMethod: 'CASH', rentAdjusted: 0 } }],
      advances: [{ status: 'ACTIVE', amount: 900, method: 'CASH', receivedOn: at(day), refunds: [] }, { status: 'CANCELLED', amount: 9, method: 'CASH', receivedOn: at(day) }],
      bookings: [{ status: 'CONFIRMED', receipts: [{ amount: 1000, method: 'CASH', receivedOn: day }] }],
      expenses: [{ expenseDate: at(day), amount: 300, paymentMethod: 'CASH', category: 'MILK' }, { expenseDate: at(day), amount: 40, paymentMethod: 'CARD', category: 'GAS' }],
    })
    assert.deepEqual(figures, { in: { total: 3900, CASH: 1900, ONLINE: 2000, OTHER: 0 }, back: { total: 4000, CASH: 4000, ONLINE: 0, OTHER: 0 }, spent: { total: 340, CASH: 300, ONLINE: 40, OTHER: 0 } })
  })
  it('says what changed after closing, also from cash to online', () => {
    const before = dayMoney({ day, payments: [paid()] }).figures
    assert.deepEqual(dayChanges(before, before), [])
    assert.deepEqual(dayChanges(before, dayMoney({ day, payments: [paid({ method: 'UPI' })] }).figures), [{ side: 'in', way: 'CASH', before: 100, now: 0 }, { side: 'in', way: 'ONLINE', before: 0, now: 100 }])
  })
  it('works out the cash in hand at the end of the day', () => {
    const book = { start: { from: '2026-12-08', amount: 500 }, entries: [
      { day: '2026-12-11', amount: 9999 }, { day, amount: 1000, kind: 'RENT' }, { day, amount: -300, kind: 'EXPENSE' }, { day, amount: -200, kind: 'HANDED_OVER' }, { day: '2026-12-09', amount: 50, kind: 'RENT' }],
    handovers: [{ day, amount: 200, status: 'CONFIRMED' }, { day, amount: 100, status: 'WAITING' }, { day: '2026-12-11', amount: 70, status: 'WAITING' }, { day, amount: 5, status: 'REFUSED' }] }
    assert.deepEqual(cashAtEnd(book, day), { before: 550, taken: 1000, spent: 300, handed: 300, waiting: 100, expected: 950 })
    assert.equal(cashAtEnd(book, '2026-12-07'), null)
    assert.equal(cashAtEnd({ start: null }, day), null)
  })
})
