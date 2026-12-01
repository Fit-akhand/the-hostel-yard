import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { phoneForms, storedPhone } from '../src/utils/loginPhone.js'

describe('sign-in mobile numbers', () => {
  it('stores an Indian mobile as ten digits however it is typed', () => {
    for (const typed of ['9876543210', '+91 98765 43210', '91-98765-43210', '098765 43210']) assert.equal(storedPhone(typed), '9876543210', typed)
    assert.equal(storedPhone('+971 50 123 4567'), '+971501234567')
  })
  it('refuses dummy and short numbers', () => {
    for (const typed of ['0000000001', '12345', '', 'abc']) assert.equal(storedPhone(typed), null, typed)
  })
  it('knows the forms an account may have been saved in', () => {
    assert.deepEqual(phoneForms('+91 98765 43210'), ['9876543210', '+919876543210', '919876543210'])
    assert.deepEqual(phoneForms('0000000001'), [])
  })
})
