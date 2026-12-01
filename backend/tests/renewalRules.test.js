import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { renewalTerms, termDifferences } from '../src/utils/renewalRules.js'

const old = { startDate: '2026-01-01', durationMonths: 11, lockInMonths: 11, monthlyRent: 8000, deposit: 8000, dueDay: 5, noticePeriodDays: 30, roomNumber: '101', bedNumber: 'A', roomType: 'DOUBLE' }

describe('agreement renewal', () => {
  it('keeps the old terms, takes today’s room and rent, and starts on the given day', () => {
    const next = renewalTerms({ old, current: { monthlyRent: 9000, dueDay: 5, roomNumber: '202', bedNumber: 'B', roomType: 'DOUBLE', deposit: 8000, noticePeriodDays: 15 }, months: 6, startDate: '2026-12-01' })
    assert.deepEqual([next.startDate, next.durationMonths, next.monthlyRent, next.noticePeriodDays, next.lockInMonths], ['2026-12-01', 6, 9000, 30, 6])
    assert.deepEqual(termDifferences(old, next).map((d) => d.key), ['monthlyRent', 'roomNumber', 'bedNumber'])
  })
  it('keeps a shorter lock-in and old values the app no longer knows', () => {
    const next = renewalTerms({ old: { ...old, lockInMonths: 3 }, current: { monthlyRent: 0, roomNumber: '', deposit: 8000 }, months: 12, startDate: '2026-12-01' })
    assert.deepEqual([next.lockInMonths, next.monthlyRent, next.roomNumber], [3, 8000, '101'])
  })
})
