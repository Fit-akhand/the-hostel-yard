import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { accountantMayOpen, accountsFrom, flagsOf, isCountDue, maybeTwice, versionOf, viewOnly } from '../src/utils/accountRules.js'

const expense = (extra = {}) => ({ _id: 'a', property: 'p1', amount: 900, category: 'MILK', paymentMethod: 'CASH', expenseDate: new Date('2027-01-05T06:00:00Z'), paidByName: 'Asha', status: 'ACTIVE', ...extra })

describe('what the accountant sees', () => {
  it('points out a missing bill, transaction number or payer', () => {
    assert.deepEqual(flagsOf(expense()), ['NO_BILL'])
    assert.deepEqual(flagsOf(expense({ hasBill: true })), [])
    assert.deepEqual(flagsOf(expense({ amount: 499 })), [])
    assert.deepEqual(flagsOf(expense({ category: 'SALARY' })), [])
    assert.deepEqual(flagsOf(expense({ amount: 499, paymentMethod: 'UPI', paidByName: null })), ['NO_REFERENCE', 'NO_PAYER'])
    assert.deepEqual(flagsOf(expense({ amount: 499, paymentMethod: 'UPI', reference: 'X' })), [])
  })

  it('finds entries that may have been made twice', () => {
    const twice = maybeTwice([expense(), expense({ _id: 'b' }), expense({ _id: 'c', property: 'p2' }), expense({ _id: 'd', amount: 901 }), expense({ _id: 'e', expenseDate: new Date('2027-01-06T06:00:00Z') })])
    assert.deepEqual([...twice], ['a', 'b'])
  })

  it('asks for a new check when the entry changes, not when a bill is added', () => {
    const seen = versionOf(expense())
    assert.equal(versionOf(expense({ hasBill: true, reference: 'X', description: 'later' })), seen)
    for (const change of [{ amount: 901 }, { paymentMethod: 'UPI' }, { category: 'GAS' }, { paidByName: 'Ravi' }, { status: 'VOIDED' }, { expenseDate: new Date('2027-01-06T06:00:00Z') }]) assert.notEqual(versionOf(expense(change)), seen)
  })

  it('opens only the accounts screens', () => {
    for (const path of ['/api/accounts/home?month=2027-01', '/api/auth/me', '/api/auth/me/photo', '/api/notifications']) assert.equal(accountantMayOpen(path), true, path)
    for (const path of ['/api/accountants', '/api/accountsx', '/api/tenants', '/api/expenses', '/api/cash', '/api/documents', '/api/auth/owner-test', '/api/payments?x=/api/accounts/', '/API/accounts', '/x/api/accounts']) assert.equal(accountantMayOpen(path), false, path)
  })
})

describe('when the accountant checks', () => {
  it('starts on 1 January 2027 by Indian time', () => {
    assert.equal(accountsFrom(), '2027-01-01')
    assert.equal(viewOnly(expense({ expenseDate: new Date('2026-12-31T18:29:00Z') })), true)
    assert.equal(viewOnly(expense({ expenseDate: new Date('2026-12-31T18:30:00Z') })), false)
  })
  it('asks for a cash count every week and on the last day of the month', () => {
    assert.equal(isCountDue(undefined, '2027-01-10'), true)
    assert.equal(isCountDue('2027-01-04', '2027-01-10'), false)
    assert.equal(isCountDue('2027-01-03', '2027-01-10'), true)
    assert.equal(isCountDue('2027-01-29', '2027-01-31'), true)
    assert.equal(isCountDue('2027-01-31', '2027-01-31'), false)
    assert.equal(isCountDue('2027-02-27', '2027-02-28'), true)
  })
})
