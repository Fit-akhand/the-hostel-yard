import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { bedMapState } from '../src/utils/bedMapRules.js'
import { addMonthsToDay, agreementEndDay, endingGroup, rentCycleFor, reminderDue } from '../src/utils/agreementDates.js'

const bed = (over) => bedMapState({ roomStatus: 'ACTIVE', bedStatus: 'AVAILABLE', ...over })

describe('room map colours', () => {
  it('separates vacant, booked, occupied and vacating beds', () => {
    assert.equal(bed({}), 'VACANT')
    assert.equal(bed({ held: true }), 'BOOKED')
    assert.equal(bed({ bedStatus: 'OCCUPIED', resident: { status: 'ACTIVE' } }), 'OCCUPIED')
    assert.equal(bed({ bedStatus: 'OCCUPIED', resident: { status: 'NOTICE_PERIOD' }, held: true }), 'VACATING')
    assert.equal(bed({ bedStatus: 'OCCUPIED' }), 'OCCUPIED')
  })

  it('shows maintenance and inactive beds and rooms', () => {
    assert.equal(bed({ bedStatus: 'MAINTENANCE' }), 'MAINTENANCE')
    assert.equal(bed({ roomStatus: 'MAINTENANCE' }), 'MAINTENANCE')
    assert.equal(bed({ bedStatus: 'INACTIVE' }), 'INACTIVE')
    assert.equal(bed({ roomStatus: 'INACTIVE', held: true }), 'INACTIVE')
  })

  it('keeps showing a resident in a room marked for maintenance', () => {
    assert.equal(bed({ roomStatus: 'MAINTENANCE', resident: { status: 'ACTIVE' } }), 'OCCUPIED')
  })
})

describe('agreement dates', () => {
  it('runs whole rent cycles: moved in 1st-14th ends at month end, 15th-31st ends on the 14th', () => {
    assert.equal(agreementEndDay('2026-12-01', 11), '2027-10-31')
    assert.equal(agreementEndDay('2026-12-05', 3), '2027-02-28')
    assert.equal(agreementEndDay('2026-12-14', 3), '2027-02-28')
    assert.equal(agreementEndDay('2026-12-15', 3), '2027-03-14')
    assert.equal(agreementEndDay('2026-12-20', 3), '2027-03-14')
    assert.equal(agreementEndDay('2026-12-31', 3), '2027-03-14')
    assert.equal(agreementEndDay('2026-11-26', 11), '2027-10-14')
    assert.equal(addMonthsToDay('2027-01-31', 1), '2027-02-28')
    assert.equal(agreementEndDay('2028-01-31', 1), '2028-02-14')
  })

  it('sets the rent cycle from the move-in day', () => {
    assert.deepEqual([1, 7, 14].map((d) => rentCycleFor(`2026-12-${String(d).padStart(2, '0')}`)), Array(3).fill({ cycle: '1-7', dueDay: 1 }))
    assert.deepEqual([15, 20, 31].map((d) => rentCycleFor(`2026-12-${d}`)), Array(3).fill({ cycle: '15-20', dueDay: 15 }))
  })

  it('sorts end dates into ended, this month, next month and later', () => {
    const today = '2026-11-26'
    assert.deepEqual(['2026-11-25', '2026-11-26', '2026-12-31', '2027-01-01'].map((d) => endingGroup(d, today)), ['ENDED', 'THIS_MONTH', 'NEXT_MONTH', 'LATER'])
    assert.equal(endingGroup('2027-01-15', '2026-12-10'), 'NEXT_MONTH')
  })

  it('reminds from one month before until the end', () => {
    assert.ok(!reminderDue('2026-12-27', '2026-11-26'))
    assert.ok(reminderDue('2026-12-26', '2026-11-26'))
    assert.ok(reminderDue('2026-11-26', '2026-11-26'))
    assert.ok(!reminderDue('2026-11-25', '2026-11-26'))
  })
})
