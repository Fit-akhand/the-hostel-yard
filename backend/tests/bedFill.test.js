import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { missingBedNames } from '../src/services/bedFillService.js'

describe('beds a room is missing', () => {
  it('names the next free letters, as many as are missing', () => {
    assert.deepEqual(missingBedNames(3, ['A']), ['B', 'C'])
    assert.deepEqual(missingBedNames(2, []), ['A', 'B'])
  })
  it('skips letters already used, in any case', () => {
    assert.deepEqual(missingBedNames(3, ['a', 'C']), ['B'])
  })
  it('adds nothing when the room is full', () => {
    assert.deepEqual(missingBedNames(2, ['A', 'B']), [])
  })
})
