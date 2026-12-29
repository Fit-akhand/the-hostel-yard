// The cash each manager holds, over HTTP. Uses its own throwaway database next to the one of leadFlow.e2e.test.js.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_cash'; return u.toString() })()

describe('cash with managers', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, today, addDays, at, tenant
  const who = {}
  const ids = {}
  const call = async (as, method, path, body) => {
    const response = await fetch(`${base}/api${/^\/(expenses|finance-settings|payroll|employees)/.test(path) ? '' : '/cash'}${path}`, { method, headers: { cookie: `accessToken=${who[as]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message}`)
    return result.data
  }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/)
    Object.assign(process.env, { JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console' })
    const { default: app } = await import('../src/app.js')
    const rules = await import('../src/utils/passRules.js')
    addDays = rules.addDays
    today = rules.todayInIndia()
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
    M = mongoose.models
    const { generateAccessToken } = await import('../src/utils/token.js')
    for (const [i, [key, role]] of [['owner', 'BUSINESS_OWNER'], ['asha', 'PROPERTY_MANAGER'], ['vikas', 'PROPERTY_MANAGER'], ['resident', 'TENANT'], ['stranger', 'BUSINESS_OWNER']].entries()) {
      ids[key] = (await M.User.create({ name: key, role, phone: `910000000${i}`, status: 'ACTIVE' }))._id
    }
    const org = await M.Organization.create({ name: 'Cash', owner: ids.owner })
    const other = await M.Organization.create({ name: 'Other', owner: ids.stranger })
    await M.User.updateMany({}, { organization: org._id })
    await M.User.updateOne({ _id: ids.stranger }, { organization: other._id })
    const property = await M.Property.create({ organization: org._id, name: 'A', type: 'PG', address: '1 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' })
    at = { organization: org._id, property: property._id }
    tenant = (await M.Tenant.create({ ...at, name: 'Ravi', phone: '9800000001', gender: 'MALE', moveInDate: new Date('2026-11-01'), user: ids.resident }))._id
    for (const key of Object.keys(ids)) who[key] = generateAccessToken(await M.User.findById(ids[key]))
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => { server?.close(); await mongoose?.disconnect() })

  it('counts cash from every place it is recorded, and nothing that is not cash in hand', async () => {
    const id = () => new mongoose.Types.ObjectId()
    const on = new Date(today)
    const from = addDays(today, -3)
    const pay = (extra) => ({ ...at, tenant, rentDue: id(), amount: 1000, method: 'CASH', status: 'VERIFIED', paymentDate: on, recordedBy: ids.asha, ...extra })
    await M.Payment.create([
      pay({ amount: 8000 }),
      pay({ amount: 500, status: 'PENDING' }),
      pay({ amount: 700, recordedBy: ids.resident, verifiedBy: ids.asha }), // the resident reported it, Asha took it
      // none of these are cash with Asha
      pay({ amount: 11, method: 'UPI' }), pay({ amount: 13, status: 'REJECTED' }), pay({ amount: 17, recordedBy: ids.owner, verifiedBy: ids.asha }),
      pay({ amount: 19, notes: 'Adjusted from security deposit' }), pay({ amount: 23, notes: 'Adjusted from security deposit. Leaving soon' }),
      pay({ amount: 29, paymentDate: new Date(addDays(from, -1)) }),
    ], { ordered: true })
    const receipt = (amount, method, recordedBy = ids.asha) => ({ amount, method, receivedOn: today, recordedBy })
    await M.Deposit.create({
      ...at, tenant, amount: 6000, receivedOn: today, method: 'CASH', recordedBy: ids.asha, receipts: [receipt(4000, 'CASH'), receipt(2000, 'UPI')],
      status: 'SETTLED', settlement: { settledOn: today, refundAmount: 1500, refundMethod: 'CASH', settledBy: ids.asha },
    })
    await M.AdvanceRent.create({ ...at, tenant, amount: 900, method: 'CASH', receivedOn: on, receiptNumber: 'R1', takenBy: ids.asha, refunded: 100, refunds: [{ amount: 100, method: 'CASH', by: ids.asha }] })
    await M.AdvanceRent.create({ ...at, tenant, amount: 31, method: 'CASH', receivedOn: on, receiptNumber: 'R2', takenBy: ids.asha, status: 'CANCELLED' })
    const booking = { ...at, createdBy: ids.asha, guest: { name: 'Neha', phone: '9800000002' }, expectedMoveInDate: on }
    await M.Booking.create([
      { ...booking, receipts: [receipt(2000, 'CASH')], status: 'CANCELLED', cancelledBy: ids.asha, refund: { amount: 1200, method: 'CASH', on: today } },
      { ...booking, receipts: [receipt(37, 'CASH')], status: 'COMPLETED' }, // already in the rent and security
    ], { ordered: true })
    const spend = { ...at, category: 'MILK', amount: 300, paymentMethod: 'CASH', expenseDate: on, recordedBy: ids.asha }
    await M.Expense.create([spend, { ...spend, amount: 41, paymentMethod: 'UPI' }, { ...spend, amount: 43, status: 'VOIDED' }], { ordered: true })

    assert.equal((await ok('asha', 'GET', `/${ids.asha}`)).start, null)
    const book = await ok('owner', 'PUT', `/${ids.asha}/start`, { from, amount: 250 })
    assert.equal(book.taken, 8000 + 500 + 700 + 4000 + 900 + 2000)
    assert.equal(book.spent, 1500 + 100 + 1200 + 300)
    assert.equal(book.inHand, 250 + 16100 - 3100)
    assert.equal(book.entries.length, 10)
  })

  it('moves cash to the owner only when the owner confirms it', async () => {
    const give = (amount, extra = {}) => call('asha', 'POST', '/handovers', { amount, day: today, ...extra })
    assert.match((await give(13251)).message, /Only ₹13,250/)
    assert.equal((await give(100, { day: addDays(today, 1) })).status, 400)
    assert.equal((await give(100, { day: addDays(today, -4) })).status, 400)
    let book = (await give(10000)).data
    assert.deepEqual([book.inHand, book.waiting], [13250, 10000])
    assert.equal((await give(10000)).status, 400)
    assert.equal((await give(2000)).status, 201)
    assert.equal((await give(2000)).status, 400, 'more than what is left')
    assert.equal((await call('owner', 'PUT', `/${ids.asha}/start`, { from: today, amount: 0 })).status, 409)

    const [first, second] = [...(await ok('owner', 'GET', '')).find((p) => p.user.name === 'asha').toConfirm].sort((a, b) => b.amount - a.amount)
    assert.equal((await call('asha', 'POST', `/handovers/${first._id}/answer`, { received: true })).status, 403)
    assert.equal((await call('stranger', 'POST', `/handovers/${first._id}/answer`, { received: true })).status, 409)
    assert.equal((await call('owner', 'POST', `/handovers/${second._id}/answer`, { received: false })).status, 400)
    await ok('owner', 'POST', `/handovers/${first._id}/answer`, { received: true })
    assert.equal((await call('owner', 'POST', `/handovers/${first._id}/answer`, { received: true })).status, 409)
    await ok('owner', 'POST', `/handovers/${second._id}/answer`, { received: false, reason: 'Only a note came' })
    book = await ok('asha', 'GET', `/${ids.asha}`)
    assert.deepEqual([book.inHand, book.waiting, book.handed, book.spent], [3250, 0, 10000, 3100])

    // Taken back by the manager, and written by the owner.
    const third = (await give(50)).data.handovers.find((h) => h.status === 'WAITING')
    assert.equal((await call('vikas', 'POST', `/handovers/${third._id}/cancel`)).status, 409)
    await ok('asha', 'POST', `/handovers/${third._id}/cancel`)
    assert.equal((await ok('owner', 'POST', '/handovers', { userId: ids.asha, amount: 250, day: today })).inHand, 3000)
    assert.equal((await call('owner', 'POST', '/handovers', { amount: 250, day: today })).status, 400)
  })

  it('shows each manager only their own cash', async () => {
    assert.equal((await call('vikas', 'GET', `/${ids.asha}`)).status, 403)
    assert.equal((await call('vikas', 'POST', '/handovers', { userId: ids.asha, amount: 1, day: today })).status, 403)
    assert.equal((await call('vikas', 'POST', '/handovers', { amount: 1, day: today })).status, 409, 'not started')
    assert.equal((await call('vikas', 'PUT', `/${ids.vikas}/start`, { from: today, amount: 0 })).status, 403)
    assert.equal((await call('asha', 'GET', '')).status, 403)
    assert.equal((await call('resident', 'GET', `/${ids.asha}`)).status, 403)
    assert.equal((await call('stranger', 'GET', `/${ids.asha}`)).status, 404)
    assert.equal((await ok('stranger', 'GET', '')).length, 0)
    assert.equal((await ok('owner', 'GET', '')).length, 2)
    // Counting again from today forgets the older days.
    const again = await ok('owner', 'PUT', `/${ids.vikas}/start`, { from: today, amount: 75 })
    assert.deepEqual([again.inHand, again.entries.length], [75, 0])
  })

  it('keeps the details and papers of an employee, an unconfirmed salary and the month of an advance', async () => {
    const mine = await M.Property.create({ organization: at.organization, name: 'Team house', type: 'PG', address: '3 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' })
    // asha manages the team without seeing pay, vikas runs salaries, ravi may only look.
    for (const [key, permissions] of [['asha', ['VIEW_STAFF', 'MANAGE_STAFF']], ['vikas', ['MANAGE_PAYROLL', 'ADD_EXPENSES']]]) await M.PropertyManagerAssignment.create({ manager: ids[key], property: mine._id, assignedBy: ids.owner, permissions, status: 'ACTIVE' })
    const month = today.slice(0, 7)
    const next = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1)).toISOString().slice(0, 7)
    const far = `${Number(today.slice(0, 4)) + 2}-01`
    const made = await ok('vikas', 'POST', '/employees', { propertyId: String(mine._id), name: 'Nila Test', designation: 'Guard', salary: null, joinDate: `${month}-01` })
    const id = made.employee._id
    assert.equal(made.employee.salary, null)
    assert.deepEqual((await ok('vikas', 'POST', '/payroll/generate', { month, propertyId: String(mine._id) })).noSalary, ['Nila Test'])

    // Personal details by whoever manages the team; pay only by whoever runs salaries.
    assert.equal((await call('asha', 'PUT', `/employees/${id}`, { idType: 'AADHAAR', idNumber: '1234' })).status, 400)
    await ok('asha', 'PUT', `/employees/${id}`, { phone: '9100000009', address: '5 Test Lane', idType: 'AADHAAR', idNumber: '0000 0000 4321' })
    assert.equal((await call('asha', 'PUT', `/employees/${id}`, { salary: 5 })).status, 403)
    const row = await M.Employee.findById(id).lean()
    assert.deepEqual([row.idLast4, JSON.stringify(row).includes('00000000')], ['4321', false], 'only the last 4 digits are kept')
    const read = (await ok('asha', 'GET', `/employees/${id}`)).employee
    assert.deepEqual([read.address, read.canEdit, read.documents, 'salary' in read], ['5 Test Lane', true, [], false])
    assert.equal('address' in (await ok('asha', 'GET', '/employees')).employees.find((e) => e._id === id), false, 'the list carries no personal details')
    assert.equal((await ok('vikas', 'GET', `/employees/${id}`)).employee.idLast4, '4321')

    // Papers.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
    const send = (as, path, kind) => { const form = new FormData(); if (kind) form.append('kind', kind); form.append('file', new Blob([png], { type: 'image/png' }), 'a.png'); return fetch(`${base}/api/employees/${id}${path}`, { method: 'POST', headers: { cookie: `accessToken=${who[as]}` }, body: form }) }
    const open = (as, path) => fetch(`${base}/api/employees/${id}${path}`, { headers: { cookie: `accessToken=${who[as]}` } }).then((r) => r.status)
    assert.equal((await send('asha', '/photo')).status, 200)
    assert.equal((await send('stranger', '/photo')).status >= 400, true)
    assert.equal((await send('asha', '/documents', 'AADHAAR_FRONT')).status, 201)
    const again = await (await send('asha', '/documents', 'AADHAAR_FRONT')).json()
    assert.equal(again.data.documents.length, 1, 'a new Aadhaar photo takes the place of the old one')
    assert.equal((await send('asha', '/documents', 'NOPE')).status, 400)
    const paper = `/documents/${again.data.documents[0]._id}`
    await M.PropertyManagerAssignment.updateOne({ manager: ids.asha, property: mine._id }, { permissions: ['VIEW_STAFF'] })
    assert.deepEqual([await open('vikas', '/photo'), await open('vikas', paper), await open('asha', '/photo'), await open('asha', paper), await open('stranger', '/photo'), await open('stranger', paper)].map((s) => s < 300), [true, true, true, false, false, false])
    const look = (await ok('asha', 'GET', `/employees/${id}`)).employee
    assert.deepEqual([look.canEdit, look.hasPhoto, 'address' in look, 'idLast4' in look, look.documents.length], [false, true, false, false, 0])
    assert.equal((await call('asha', 'PUT', `/employees/${id}`, { phone: '9100000008' })).status, 403)
    await ok('vikas', 'DELETE', `/employees/${id}${paper}`)

    // Which month the advance is of.
    const give = (extra) => call('vikas', 'POST', '/payroll/adjustments', { employeeId: id, type: 'ADVANCE', amount: 500, date: today, paymentMethod: 'UPI', ...extra })
    assert.equal((await give({ month: far })).status, 400)
    const advance = (await give({ month: next })).data.adjustment
    const expense = await M.Expense.findById(advance.expense).lean()
    assert.deepEqual([advance.month, expense.salaryMonth, String(expense.paidToEmployee)], [next, next, id])
    const list = (await ok('vikas', 'GET', `/payroll/adjustments?type=ADVANCE&propertyId=${mine._id}`)).adjustments
    assert.deepEqual(list.map((a) => [a.employee.name, a.month, a.property.name]), [['Nila Test', next, 'Team house']])
    // Once the salary is known it is made, and next month's advance is not taken from this one.
    await ok('vikas', 'PUT', `/employees/${id}`, { salary: 9000 })
    await ok('vikas', 'POST', '/payroll/generate', { month, propertyId: String(mine._id) })
    const slip = (await ok('vikas', 'GET', `/payroll?month=${month}&propertyId=${mine._id}`)).payrolls[0]
    assert.deepEqual([slip.baseSalary, slip.advanceRecovered], [9000, 0])
    await ok('vikas', 'POST', `/payroll/${slip._id}/pay`, { method: 'UPI' })
    assert.equal((await M.Expense.findOne({ property: mine._id, description: /^Salary/ }).lean()).salaryMonth, month)
    assert.equal((await give({ month })).status, 409, 'that month is already paid')
    for (const name of ['Employee', 'PropertyManagerAssignment', 'Expense', 'Payroll', 'PayrollAdjustment']) await M[name].deleteMany({ property: mine._id })
    await M.Property.deleteOne({ _id: mine._id })
  })

  it('shows a manager in Employees by themselves, once, at every property they look after', async () => {
    const { assignManagerToProperty } = await import('../src/services/managerDirectoryService.js')
    const owner = await M.User.findById(ids.owner)
    const place = (name) => M.Property.create({ organization: at.organization, name, type: 'PG', address: '4 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' })
    const [first, second] = [await place('First house'), await place('Second house')]
    const boss = await M.User.create({ name: 'Mira Test', phone: '9100000077', role: 'PROPERTY_MANAGER', organization: at.organization, status: 'ACTIVE', passwordHash: 'x' })
    const assign = (property) => assignManagerToProperty({ owner, managerId: boss._id, propertyId: property._id, permissions: ['VIEW_STAFF'] })
    await assign(first); await Promise.all([assign(second), assign(first)])
    const [mira, ...more] = await M.Employee.find({ user: boss._id }).lean()
    assert.deepEqual([more.length, mira.name, mira.designation, mira.salary, String(mira.property), mira.joinDate], [0, 'Mira Test', 'Manager', null, String(first._id), today])
    // vikas runs salaries at the second house only: sees Mira there, may pay there, sees no pay of the first house.
    await M.PropertyManagerAssignment.create({ manager: ids.vikas, property: second._id, assignedBy: ids.owner, permissions: ['MANAGE_PAYROLL', 'ADD_EXPENSES'], status: 'ACTIVE' })
    const seen = (await ok('vikas', 'GET', `/employees?propertyId=${second._id}`)).employees
    assert.deepEqual(seen.map((e) => [e.name, 'salary' in e]), [['Mira Test', false]])
    const one = (await ok('vikas', 'GET', `/employees/${mira._id}`)).employee
    assert.deepEqual([one.canEdit, 'salary' in one], [false, false])
    assert.equal((await call('vikas', 'PUT', `/employees/${mira._id}`, { salary: 1 })).status, 403)
    assert.equal((await call('stranger', 'GET', `/employees/${mira._id}`)).status >= 400, true)
    assert.deepEqual((await ok('vikas', 'GET', `/expenses/employees?propertyId=${second._id}`)).employees.map((e) => e.name), ['Mira Test'])
    const paid = await call('vikas', 'POST', '/expenses', { propertyId: String(second._id), category: 'SALARY', amount: 10, paymentMethod: 'UPI', expenseDate: new Date().toISOString(), employeeId: String(mira._id), salaryMonth: today.slice(0, 7) })
    assert.deepEqual([paid.status, paid.data.expense.paidTo], [201, 'Mira Test'])
    // The salary itself is made at the first house only.
    await ok('owner', 'PUT', `/employees/${mira._id}`, { salary: 100 })
    for (const property of [first, second]) await ok('owner', 'POST', '/payroll/generate', { month: today.slice(0, 7), propertyId: String(property._id) })
    assert.equal(await M.Payroll.countDocuments({ employee: mira._id }), 1)
    for (const name of ['Employee', 'PropertyManagerAssignment', 'Expense', 'Payroll']) await M[name].deleteMany({ property: { $in: [first._id, second._id] } })
    await M.User.deleteOne({ _id: boss._id }); await M.Property.deleteMany({ _id: { $in: [first._id, second._id] } })
  })

  it('keeps the salary still to pay to someone who left, and brings it down as it is paid', async () => {
    const house = await M.Property.create({ organization: at.organization, name: 'Left house', type: 'PG', address: '6 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' })
    for (const [key, permissions] of [['asha', ['VIEW_STAFF', 'ADD_EXPENSES', 'EDIT_EXPENSES']], ['vikas', ['MANAGE_PAYROLL', 'ADD_EXPENSES']]]) await M.PropertyManagerAssignment.create({ manager: ids[key], property: house._id, assignedBy: ids.owner, permissions, status: 'ACTIVE' })
    const propertyId = String(house._id)
    const start = addDays(today, -60)
    const person = { propertyId, designation: 'Cook', salary: 9000, joinDate: start }
    const stays = (await ok('vikas', 'POST', '/employees', { ...person, name: 'Stays Test' })).employee
    const goes = (await ok('vikas', 'POST', '/employees', { ...person, name: 'Goes Test' })).employee
    // Someone who left before the app knew them.
    for (const leftDate of [addDays(today, 1), addDays(start, -1)]) assert.equal((await call('vikas', 'POST', '/employees', { ...person, name: 'Bad', leftDate })).status, 400)
    const before = (await ok('vikas', 'POST', '/employees', { ...person, name: 'Before Test', leftDate: addDays(today, -10), salaryDue: 3000 })).employee
    assert.equal(before.status, 'LEFT')
    const leave = (body) => call('vikas', 'PATCH', `/employees/${goes._id}/status`, { status: 'LEFT', ...body })
    assert.equal((await leave({ leftDate: addDays(today, 1) })).status, 400)
    assert.equal((await leave({ leftDate: today, salaryDue: 5000 })).status, 200)

    const list = async (as = 'vikas') => Object.fromEntries((await ok(as, 'GET', `/expenses/employees?propertyId=${propertyId}`)).employees.map((e) => [e.name, [e.left, e.due]]))
    assert.deepEqual(await list(), { 'Stays Test': [false, 0], 'Goes Test': [true, 5000], 'Before Test': [true, 3000] })
    assert.deepEqual((await list('asha'))['Goes Test'], [true, 0], 'the amount is only for whoever runs salaries')
    assert.equal('toPay' in (await ok('asha', 'GET', `/employees/${goes._id}`)).employee, false)

    const pay = async (amount) => (await ok('asha', 'POST', '/expenses', { propertyId, category: 'SALARY', amount, paymentMethod: 'UPI', expenseDate: new Date().toISOString(), employeeId: goes._id, salaryMonth: today.slice(0, 7) })).expense
    const part = await pay(2000)
    assert.equal((await list())['Goes Test'][1], 3000)
    assert.equal((await ok('vikas', 'GET', `/employees/${goes._id}`)).employee.toPay, 3000)
    await M.Expense.updateOne({ _id: part._id }, { status: 'VOIDED' })
    assert.equal((await list())['Goes Test'][1], 5000, 'a cancelled payment is due again')
    await pay(6000)
    assert.equal((await list())['Goes Test'][1], 0, 'never below zero')
    // Written again: counting starts afresh. No amount: nothing is due.
    await leave({ leftDate: today, salaryDue: 700 }); assert.equal((await list())['Goes Test'][1], 700)
    await leave({ leftDate: today, salaryDue: null }); assert.equal((await list())['Goes Test'][1], 0)
    assert.ok(stays._id && before._id)
    for (const name of ['Employee', 'PropertyManagerAssignment', 'Expense']) await M[name].deleteMany({ property: house._id })
    await M.Property.deleteOne({ _id: house._id })
  })

  it('asks which employee a salary was for', async () => {
    const other = at.property
    const mine = await M.Property.create({ organization: at.organization, name: 'Pay house', type: 'PG', address: '2 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' })
    for (const [key, permissions] of [['asha', ['VIEW_EXPENSES', 'ADD_EXPENSES', 'EDIT_EXPENSES']], ['vikas', ['ADD_EXPENSES', 'MANAGE_PAYROLL']]]) await M.PropertyManagerAssignment.create({ manager: ids[key], property: mine._id, assignedBy: ids.owner, permissions, status: 'ACTIVE' })
    const http = call
    const pay = (extra) => ({ propertyId: String(mine._id), category: 'SALARY', amount: 4000, paymentMethod: 'UPI', expenseDate: new Date().toISOString(), salaryMonth: today.slice(0, 7), ...extra })
    const made = await http('vikas', 'POST', '/employees', { propertyId: String(mine._id), name: 'Om Test', designation: 'Cook', salary: 9000, joinDate: `${today.slice(0, 7)}-01`, weeklyOff: 0 })
    assert.equal(made.status, 201)
    const om = made.data.employee._id
    const elsewhere = await M.Employee.create({ organization: at.organization, property: other, name: 'Elsewhere', designation: 'Cook', salary: 1, joinDate: today })

    // Someone who only adds expenses sees names, no salaries, and cannot add people.
    await http('vikas', 'POST', '/payroll/generate', { month: today.slice(0, 7), propertyId: String(mine._id) })
    const [seen, full] = [await http('asha', 'GET', `/expenses/employees?propertyId=${mine._id}`), await http('vikas', 'GET', `/expenses/employees?propertyId=${mine._id}`)]
    assert.deepEqual([seen.data.canAdd, seen.data.employees.map((e) => [e.name, e.toPay.length])], [false, [['Om Test', 0]]])
    assert.deepEqual([full.data.canAdd, full.data.employees[0].toPay.length], [true, 1])
    assert.equal((await http('asha', 'POST', '/employees', { propertyId: String(mine._id), name: 'No', designation: 'Cook', salary: 1, joinDate: today })).status, 403)
    assert.equal((await http('stranger', 'GET', `/expenses/employees?propertyId=${mine._id}`)).status >= 400, true)

    for (const extra of [{}, { employeeId: null, paidTo: 'Typed' }, { employeeId: String(elsewhere._id) }]) assert.equal((await http('asha', 'POST', '/expenses', pay(extra))).status, 400)
    const saved = (await http('asha', 'POST', '/expenses', pay({ employeeId: om, paidTo: 'Typed' }))).data.expense
    assert.deepEqual([saved.paidTo, saved.paidToEmployee], ['Om Test', om])
    assert.equal((await http('asha', 'POST', '/expenses', pay({ category: 'MILK' }))).status, 201, 'other expenses need no employee')
    const slip = (await http('vikas', 'GET', `/payroll?month=${today.slice(0, 7)}&propertyId=${mine._id}`)).data.payrolls[0]
    assert.deepEqual(slip.direct, [{ day: today, amount: 4000 }])

    // The month the salary is for: needed, never one that has not begun, and kept with the entry.
    assert.equal(saved.salaryMonth, today.slice(0, 7))
    const shift = (count) => new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + count, 1)).toISOString().slice(0, 7)
    for (const salaryMonth of [null, shift(1), '2026-13']) assert.equal((await http('asha', 'POST', '/expenses', pay({ employeeId: om, salaryMonth }))).status, 400)
    const late = (await http('asha', 'POST', '/expenses', pay({ employeeId: om, amount: 700, salaryMonth: shift(-1) }))).data.expense
    assert.equal(late.salaryMonth, shift(-1))
    assert.deepEqual((await http('vikas', 'GET', `/payroll?month=${today.slice(0, 7)}&propertyId=${mine._id}`)).data.payrolls[0].direct.map((d) => d.amount), [4000], 'last month\'s salary paid now is not this month\'s')

    // An old salary without a name: other fields can be edited, then the employee is chosen; it cannot be emptied.
    const old = await M.Expense.create({ organization: at.organization, property: mine._id, category: 'SALARY', amount: 500, paymentMethod: 'UPI', expenseDate: new Date(), recordedBy: ids.asha })
    const edit = (body, id = old._id) => http('asha', 'PUT', `/expenses/${id}`, body)
    assert.equal((await edit({ description: 'Note' })).status, 200)
    const named = (await edit({ employeeId: om })).data.expense
    assert.deepEqual([named.paidTo, named.history.at(-1).field], ['Om Test', 'paidTo'])
    assert.equal((await edit({ employeeId: null })).status, 400)
    assert.equal((await edit({ paidTo: 'Someone', description: 'x' })).data.expense.paidTo, 'Om Test')
    const moved = (await edit({ category: 'OTHER', otherType: 'Gift', paidTo: 'Shop' })).data.expense
    assert.deepEqual([moved.paidTo, moved.paidToEmployee, moved.salaryMonth], ['Shop', null, null])
    assert.equal((await edit({ category: 'SALARY' })).status, 400)
    await M.Employee.deleteMany({ property: mine._id }); await M.Employee.deleteOne({ _id: elsewhere._id })
    await M.PropertyManagerAssignment.deleteMany({ property: mine._id }); await M.Expense.deleteMany({ property: mine._id }); await M.Payroll.deleteMany({ property: mine._id }); await M.Property.deleteOne({ _id: mine._id })
  })

  it('names who paid each expense, and takes cash from the manager who spent it', async () => {
    const everything = ['VIEW_EXPENSES', 'ADD_EXPENSES', 'EDIT_EXPENSES', 'MANAGE_PAYROLL']
    for (const key of ['asha', 'vikas']) await M.PropertyManagerAssignment.create({ manager: ids[key], property: at.property, assignedBy: ids.owner, permissions: key === 'asha' ? everything : ['VIEW_EXPENSES'], status: 'ACTIVE' })
    const work = { ...at, designation: 'Cook', salary: 9000, joinDate: '2026-01-01' }
    const cook = await M.Employee.create({ ...work, name: 'Cook Kaka', phone: '9800000077' })
    await M.Employee.create([{ ...work, name: 'Vikas on payroll', user: ids.vikas }, { ...work, name: 'Asha by phone', phone: '+91 9100000001' }, { ...work, name: 'Gone', status: 'LEFT' }], { ordered: true })
    await M.User.updateOne({ _id: ids.asha }, { phone: '919100000001' })
    const property = String(at.property)
    const spend = (extra) => ({ propertyId: property, category: 'MILK', amount: 100, paymentMethod: 'CASH', expenseDate: today, ...extra })
    const add = async (as, extra) => (await ok(as, 'POST', '/expenses', spend(extra))).expense
    const inHand = async (key) => (await ok('owner', 'GET', `/${ids[key]}`)).inHand

    // Before the owner writes the name, an online expense says nothing instead of a wrong name.
    assert.equal((await add('asha', { paymentMethod: 'UPI' })).paidByName, null)
    assert.equal((await call('asha', 'PUT', '/finance-settings', { onlinePayerName: 'Asha' })).status, 403)
    await ok('owner', 'PUT', '/finance-settings', { onlinePayerName: ' Test Owner ' })

    const payers = await ok('asha', 'GET', `/expenses/payers?propertyId=${property}`)
    assert.deepEqual(payers.people.map((p) => [p.name, p.role]), [['Test Owner', 'Owner'], ['asha', 'Manager'], ['vikas', 'Manager'], ['Cook Kaka', 'Cook']])
    assert.deepEqual([payers.onlineName, payers.me], ['Test Owner', `user:${ids.asha}`])
    assert.equal(JSON.stringify(payers).includes('9800000077'), false, 'names only, no phone numbers')
    for (const who_ of ['vikas', 'resident']) assert.equal((await call(who_, 'GET', `/expenses/payers?propertyId=${property}`)).status, 403)
    assert.equal((await call('stranger', 'GET', `/expenses/payers?propertyId=${property}`)).status, 404)

    // Online is always the owner's name, whatever is sent.
    for (const paymentMethod of ['UPI', 'BANK_TRANSFER', 'CARD']) {
      const e = await add('asha', { paymentMethod, paidBy: `user:${ids.vikas}` })
      assert.deepEqual([e.paidByName, e.paidByUser], ['Test Owner', null])
    }
    // Cash needs a person from this property.
    for (const paidBy of ['', null, `user:${ids.stranger}`, `employee:${ids.asha}`, 'x']) assert.equal((await call('asha', 'POST', '/expenses', spend({ paidBy }))).status, 400, String(paidBy))

    const before = { asha: await inHand('asha'), vikas: await inHand('vikas') }
    const wrong = await add('asha', { amount: 10, paidBy: `user:${ids.vikas}`, paidTo: 'Dairy' })
    assert.deepEqual([await inHand('asha'), await inHand('vikas')], [before.asha, before.vikas - 10], 'Vikas spent it, Asha only entered it')
    assert.equal((await ok('vikas', 'GET', `/${ids.vikas}`)).entries[0].about, 'Dairy · entered by asha')
    await add('asha', { amount: 20, paidBy: 'owner' })
    assert.equal(await inHand('asha'), before.asha, 'the owner spent their own cash')
    await add('asha', { amount: 5, paidBy: `employee:${cook._id}` })
    assert.equal(await inHand('asha'), before.asha - 5, 'the cook was given it by Asha')
    await add('asha', { amount: 3 }) // an older app version
    assert.equal(await inHand('asha'), before.asha - 8)

    // Changing it keeps the old name and moves the cash.
    const edit = async (id, body) => (await ok('asha', 'PUT', `/expenses/${id}`, body)).expense
    const mended = await edit(wrong._id, { paidBy: `user:${ids.asha}` })
    assert.deepEqual(mended.history.map((h) => [h.field, h.from, h.to]), [['paidByName', 'vikas', 'asha']])
    assert.deepEqual([await inHand('asha'), await inHand('vikas')], [before.asha - 18, before.vikas])
    assert.equal((await edit(wrong._id, { description: 'Milk' })).paidByName, 'asha')
    assert.deepEqual([(await edit(wrong._id, { paymentMethod: 'UPI' })).paidByName, await inHand('asha')], ['Test Owner', before.asha - 8])
    assert.equal((await call('asha', 'PUT', `/expenses/${wrong._id}`, { paymentMethod: 'CASH', paidBy: '' })).status, 400)
    // A new name in the settings does not rewrite what was saved.
    await ok('owner', 'PUT', '/finance-settings', { onlinePayerName: 'New Owner' })
    assert.equal((await edit(wrong._id, { paymentMethod: 'UPI', amount: 11 })).paidByName, 'Test Owner')

    // Salary advances follow the same rule.
    await ok('asha', 'POST', '/payroll/adjustments', { employeeId: String(cook._id), type: 'ADVANCE', amount: 50, date: today, paymentMethod: 'CASH', paidBy: `user:${ids.vikas}` })
    assert.equal(await inHand('vikas'), before.vikas - 50)
    assert.equal((await call('asha', 'POST', '/payroll/adjustments', { employeeId: String(cook._id), type: 'ADVANCE', amount: 50, date: today, paymentMethod: 'CASH', paidBy: 'x' })).status, 400)

    // Lists, totals and the filter.
    const report = await ok('owner', 'GET', `/expenses/report?range=CUSTOM&from=${today}&to=${today}`)
    assert.equal(report.byPaidBy.reduce((sum, g) => sum + g.total, 0), report.total)
    assert.equal(report.byPaidBy.find((g) => g.label === 'vikas').total, 50)
    assert.ok(report.byPaidBy.some((g) => g.label === 'Not written'))
    assert.deepEqual((await ok('asha', 'GET', '/expenses/payer-names')).names, ['asha', 'Cook Kaka', 'Test Owner', 'vikas'])
    assert.deepEqual((await ok('asha', 'GET', '/expenses?paidBy=vikas')).expenses.map((e) => e.amount), [50])
    assert.equal((await ok('asha', 'GET', '/expenses/summary?paidBy=Cook%20Kaka')).total, 5)
    assert.ok((await ok('owner', 'GET', '/expenses?paidBy=NONE')).expenses.every((e) => !e.paidByName))
  })
})
