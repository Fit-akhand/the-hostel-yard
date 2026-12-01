import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { expensePeriod, totalsBy } from '../src/utils/expensePeriods.js'

describe('expense periods', () => {
  const pick = ({ from, to }) => [from, to]
  it('covers this month and last month, across a new year', () => {
    assert.deepEqual(pick(expensePeriod({ range: 'THIS_MONTH', today: '2026-02-10' })), ['2026-02-01', '2026-02-28'])
    assert.deepEqual(pick(expensePeriod({ range: 'LAST_MONTH', today: '2026-01-05' })), ['2025-12-01', '2025-12-31'])
  })
  it('starts the financial year on 1 April', () => {
    assert.deepEqual(pick(expensePeriod({ range: 'FINANCIAL_YEAR', today: '2026-03-31' })), ['2025-04-01', '2026-03-31'])
    assert.deepEqual(pick(expensePeriod({ range: 'FINANCIAL_YEAR', today: '2026-04-01' })), ['2026-04-01', '2027-03-31'])
  })
  it('includes the whole last day of chosen dates and refuses bad ones', () => {
    assert.equal(expensePeriod({ range: 'CUSTOM', from: '2026-05-01', to: '2026-05-01' }).end.toISOString(), '2026-05-01T18:30:00.000Z')
    assert.equal(expensePeriod({ range: 'CUSTOM', from: '2026-05-02', to: '2026-05-01' }), null)
    assert.equal(expensePeriod({ range: 'CUSTOM', from: 'x', to: '2026-05-01' }), null)
  })
  it('adds up groups, joining the same name', () => {
    const rows = [{ who: 'Ram', amount: 5 }, { who: 'ram', amount: 7 }, { who: 'Sita', amount: 20 }]
    assert.deepEqual(totalsBy(rows, (r) => r.who, (n) => n.toLowerCase()), [{ label: 'Sita', total: 20, count: 1 }, { label: 'Ram', total: 12, count: 2 }])
  })
})
