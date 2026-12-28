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
    const response = await fetch(`${base}/api${/^\/(expenses|finance-settings|payroll)/.test(path) ? '' : '/cash'}${path}`, { method, headers: { cookie: `accessToken=${who[as]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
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
