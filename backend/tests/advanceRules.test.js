import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { advanceBalance, planAdvanceUse } from '../src/utils/advanceRules.js'

const advance = (id, amount, extra = {}) => ({ id, amount, used: 0, refunded: 0, status: 'ACTIVE', ...extra })
const due = (id, billingMonth, amount, extra = {}) => ({ _id: id, billingMonth, amount, paidAmount: 0, status: 'PENDING', dueDate: `${billingMonth}-05`, ...extra })
const flat = (uses) => uses.map((u) => [u.advance.id, u.due._id, u.amount])

describe('advance rent', () => {
  it('counts only unused money in active entries', () => {
    assert.equal(advanceBalance(advance('a', 100, { used: 30, refunded: 20 })), 50)
    assert.equal(advanceBalance(advance('a', 100, { status: 'CANCELLED' })), 0)
  })
  it('pays the oldest month first, from the oldest money, and stops when it runs out', () => {
    const uses = planAdvanceUse({ advances: [advance('a', 6000), advance('b', 5000)], dues: [due('nov', '2026-11', 8000), due('oct', '2026-10', 8000, { paidAmount: 5000, status: 'PARTIAL' })] })
    assert.deepEqual(flat(uses), [['a', 'oct', 3000], ['a', 'nov', 3000], ['b', 'nov', 5000]])
  })
  it('skips paid, cancelled and waiting-for-check months', () => {
    const dues = [due('1', '2026-01', 100, { status: 'PAID' }), due('2', '2026-02', 100, { status: 'CANCELLED' }), due('3', '2026-03', 100), due('4', '2026-04', 100)]
    assert.deepEqual(flat(planAdvanceUse({ advances: [advance('a', 1000)], dues, waiting: new Set(['3']) })), [['a', '4', 100]])
  })
})
