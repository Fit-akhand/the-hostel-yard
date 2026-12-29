// The end of a day, over HTTP.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_day'; return u.toString() })()

describe('end of day', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, org, A, B, today, tomorrow, tenant, due
  const who = {}
  const ids = {}
  const call = async (as, method, path, body) => {
    const response = await fetch(`${base}/api${path}`, { method, headers: { cookie: `accessToken=${who[as]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message} ${JSON.stringify(result.errors || '')}`)
    return result.data
  }
  const one = (as = 'asha', p = A) => ok(as, 'GET', `/days/${today}/${p}`)
  const close = (body, as = 'asha', p = A) => call(as, 'POST', `/days/${today}/${p}/close`, { times: 0, ...body })
  const spend = (extra) => M.Expense.create({ organization: org, property: A, category: 'MILK', amount: 300, paymentMethod: 'CASH', expenseDate: new Date(), recordedBy: ids.asha, ...extra })
  const pay = (extra) => ok('asha', 'POST', '/payments', { rentDueId: String(due), amount: 1000, method: 'CASH', paymentDate: new Date().toISOString(), ...extra })

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/)
    Object.assign(process.env, { JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console', CLOUDINARY_CLOUD_NAME: '' })
    const { default: app } = await import('../src/app.js')
    const rules = await import('../src/utils/passRules.js')
    today = rules.todayInIndia()
    tomorrow = rules.addDays(today, 1)
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
    M = mongoose.models
    const { generateAccessToken } = await import('../src/utils/token.js')
    for (const [i, [key, role]] of [['owner', 'BUSINESS_OWNER'], ['asha', 'PROPERTY_MANAGER'], ['ravi', 'PROPERTY_MANAGER'], ['staff', 'STAFF'], ['stranger', 'BUSINESS_OWNER']].entries()) {
      ids[key] = (await M.User.create({ name: key, role, phone: `910000040${i}`, status: 'ACTIVE' }))._id
    }
    org = (await M.Organization.create({ name: 'Day', owner: ids.owner }))._id
    const other = await M.Organization.create({ name: 'Other', owner: ids.stranger })
    await M.User.updateMany({}, { organization: org })
    await M.User.updateOne({ _id: ids.stranger }, { organization: other._id })
    const place = (name) => M.Property.collection.insertOne({ organization: org, name, status: 'ACTIVE' }).then((r) => r.insertedId)
    ;[A, B] = [await place('A'), await place('B')]
    const assign = (manager, property, permissions) => M.PropertyManagerAssignment.collection.insertOne({ organization: org, manager, property, status: 'ACTIVE', permissions })
    const all = ['VIEW_PAYMENTS', 'COLLECT_RENT', 'VERIFY_PAYMENTS', 'VIEW_EXPENSES', 'VIEW_BOOKINGS']
    await assign(ids.asha, A, all)
    await assign(ids.ravi, B, ['VIEW_EXPENSES'])
    tenant = (await M.Tenant.collection.insertOne({ organization: org, property: A, name: 'Kiran', phone: '9100000499', status: 'ACTIVE' })).insertedId
    due = (await M.RentDue.collection.insertOne({ organization: org, property: A, tenant, rentPlan: new mongoose.Types.ObjectId(), allocation: new mongoose.Types.ObjectId(), billingMonth: today.slice(0, 7), dueDate: new Date(), amount: 9000, paidAmount: 0, status: 'PENDING', adjustments: [], credits: [] })).insertedId
    for (const key of Object.keys(ids)) who[key] = generateAccessToken(await M.User.findById(ids[key]))
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => { server?.close(); await mongoose?.disconnect() })

  it('fills itself from what is entered, without cancelled expenses', async () => {
    const { payment } = await pay()
    await ok('asha', 'POST', `/payments/${payment._id}/verify`)
    await pay({ method: 'UPI', amount: 500, transactionReference: '123456789012' })
    await spend()
    await spend({ amount: 77, status: 'VOIDED' })
    await M.Booking.create({ organization: org, property: A, guest: { name: 'Neha' }, expectedMoveInDate: new Date(), createdBy: ids.asha, receipts: [{ amount: 2000, method: 'CASH', receivedOn: today, recordedBy: ids.asha }] })
    await M.Enquiry.create({ organization: org, property: A, name: 'Sam', phone: '9100000488', visits: [{ on: new Date(), outcome: 'LIKED' }] })
    const d = await one()
    assert.deepEqual([d.figures.in.total, d.figures.in.CASH, d.figures.spent.total, d.waiting.length, d.expenses.length], [3000, 3000, 300, 1, 1])
    assert.deepEqual(d.bookings.counts, { made: 1, confirmed: 0, cancelled: 0, enquiries: 1, visits: 1 })
    assert.deepEqual([d.canClose, d.close, d.cash], [true, null, null])
  })

  it('is only for the right people, properties and days', async () => {
    for (const as of ['staff', 'stranger', 'ravi']) assert.equal((await call(as, 'GET', `/days/${today}/${A}`)).status, 403, as)
    assert.equal((await call('staff', 'GET', '/days')).status, 403)
    assert.equal((await close({}, 'owner')).status, 403)
    assert.equal((await close({}, 'ravi')).status, 403)
    assert.equal((await call('asha', 'GET', `/days/${tomorrow}/${A}`)).status, 400)
    assert.equal((await call('asha', 'GET', `/days/2026-02-31/${A}`)).status, 400)
    // Only the parts a manager may see.
    const b = await one('ravi', B)
    assert.deepEqual([b.collection, b.figures.in, b.bookings, b.expenses], [null, null, null, []])
    assert.deepEqual((await ok('asha', 'GET', '/days')).properties.map((p) => p.property.name), ['A'])
  })

  it('checks the cash, and needs a reason when it differs', async () => {
    await ok('owner', 'PUT', `/cash/${ids.asha}/start`, { from: today, amount: 100 })
    assert.equal((await one()).cash.expected, 100 + 1000 + 2000 - 300)
    assert.equal((await close({})).status, 400)
    assert.equal((await close({ counted: 2700 })).status, 400)
    const saved = await Promise.all([1, 2, 3].map(() => close({ counted: 2700, reason: 'Auto fare not entered', note: 'All fine' })))
    assert.deepEqual(saved.map((s) => s.status).sort(), [200, 409, 409])
    const seen = await one('owner')
    assert.deepEqual([seen.close.byName, seen.close.cash.difference, seen.close.cash.reason, seen.close.note, seen.close.waiting.count], ['asha', -100, 'Auto fare not entered', 'All fine', 1])
    const notes = await M.Notification.find({ title: /^Day closed/ }).lean()
    assert.equal(notes.length, 1)
    assert.match(notes[0].message, /₹100 short/)
    assert.equal(notes[0].data.page, `/end-of-day/${A}?day=${today}`)
  })

  it('shows what changed later, and can be closed again', async () => {
    await spend({ amount: 40 })
    const listed = (await ok('owner', 'GET', `/days?day=${today}`)).properties
    assert.deepEqual(listed.map((p) => [p.property.name, Boolean(p.close)]), [['A', true], ['B', false]])
    assert.deepEqual(listed[0].close.changed, [{ side: 'spent', way: 'CASH', before: 300, now: 340 }])
    assert.equal((await close({ counted: 2760 })).status, 409) // opened before it was closed
    assert.equal((await close({ counted: 2760, times: 1 })).status, 200)
    const seen = await one('owner')
    assert.deepEqual([seen.close.changed, seen.close.cash.difference, seen.close.times, seen.history.length, seen.history[0].counted], [[], 0, 2, 1, 2700])
    assert.equal((await one()).history.length, 0)
  })
})
