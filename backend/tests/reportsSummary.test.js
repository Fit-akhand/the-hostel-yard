import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { endingGroupFor, lateGroupFor, monthsUpTo, rentState } from '../src/modules/reports/summaryReportService.js'

describe('reports: the rules behind each number', () => {
  it('lists the months up to the chosen one, oldest first, across a new year', () => {
    assert.deepEqual(monthsUpTo('2026-02', 4), ['2025-11', '2025-12', '2026-01', '2026-02'])
    assert.deepEqual(monthsUpTo('2026-12', 2), ['2026-11', '2026-12'])
    assert.equal(monthsUpTo('2026-06').length, 6)
  })

  it('puts each bill in one rent state', () => {
    assert.equal(rentState({ amount: 9000, paid: 9000 }), 'PAID')
    assert.equal(rentState({ amount: 9000, paid: 9500, overdue: true }), 'PAID')
    assert.equal(rentState({ amount: 9000, paid: 3000, overdue: true }), 'OVERDUE')
    assert.equal(rentState({ amount: 9000, paid: 3000 }), 'PARTIAL')
    assert.equal(rentState({ amount: 9000, paid: 0 }), 'UNPAID')
  })

  it('groups overdue rent by how late it is', () => {
    assert.deepEqual([1, 7, 8, 30, 31, 90].map(lateGroupFor), ['D1_7', 'D1_7', 'D8_30', 'D8_30', 'D30_PLUS', 'D30_PLUS'])
  })

  it('groups agreements by when they end', () => {
    const today = '2026-06-01'
    assert.deepEqual(['2026-05-31', '2026-06-30', '2026-07-20', '2026-12-01', null].map((d) => endingGroupFor(d, today)), ['ENDED', 'IN_30', 'IN_60', 'LATER', 'NO_DATE'])
  })
})
