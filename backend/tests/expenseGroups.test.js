import test from 'node:test'
import assert from 'node:assert/strict'
import { groupExpenses, nameGroups } from '../../frontend/src/utils/expenseGroups.js'

const row = (paidTo, amount, day = '2026-12-05', more = {}) => ({ category: 'SALARY', type: '', paidTo, amount, day, ...more })

test('one person paid in parts is one line, however the name was typed', () => {
  const [om, nobody] = nameGroups([row('', 9000), row('om  prakash ', 500, '2026-12-20'), row('Om Prakash', 1500)])
  assert.deepEqual([om.total, om.rows.map((r) => r.day)], [2000, ['2026-12-05', '2026-12-20']])
  assert.deepEqual([nobody.label, nobody.total], ['', 9000], 'no name comes last even when it is the biggest')
})

test('Other is split by what it was for, and the groups add up to the total', () => {
  const rows = [row('Ravi', 100, undefined, { category: 'OTHER', type: 'Auto fare' }), row('', 40, undefined, { category: 'OTHER', type: 'auto fare' }), row('Shop', 60, undefined, { category: 'OTHER' })]
  assert.deepEqual(nameGroups(rows).map((g) => [g.label, g.total]), [['Auto fare', 140], ['Shop', 60]])
  assert.equal(groupExpenses(rows, (r) => r.category)[0].total, 200)
})
