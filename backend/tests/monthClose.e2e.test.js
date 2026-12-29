// Closing a month, over HTTP.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_month'; return u.toString() })()

describe('month end', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, org, A, B, tenant, due, now, month, older, today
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
  const day = (m, d = '10') => `${m}-${d}`
  const at = (d) => new Date(`${d}T10:00:00+05:30`)
  const step = (as, name, more = {}, m = month, properties = [A]) => call(as, 'POST', `/accounts/months/${m}/${name}`, { propertyIds: properties, ...more })
  const one = (as = 'meera', m = month) => ok(as, 'GET', `/accounts/months/${m}/${A}`)
  const spend = (extra) => M.Expense.create({ organization: org, property: A, category: 'MILK', amount: 100, paymentMethod: 'CASH', expenseDate: at(day(month)), recordedBy: ids.owner, paidByName: 'x', ...extra })
  const pay = (extra) => ({ rentDueId: String(due), amount: 100, method: 'CASH', paymentDate: at(day(month)).toISOString(), ...extra })
  const check = async () => {
    const { expenses } = await ok('meera', 'GET', `/accounts/expenses?month=${month}&show=LEFT`)
    if (expenses.length) await ok('meera', 'POST', '/accounts/expenses/check', { entries: expenses.map((e) => ({ id: e._id, version: e.version })) })
  }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/)
    Object.assign(process.env, { JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console', CLOUDINARY_CLOUD_NAME: '', ACCOUNTS_FROM: '2020-01-01' })
    const { default: app } = await import('../src/app.js')
    today = (await import('../src/utils/passRules.js')).todayInIndia()
    now = today.slice(0, 7)
    const back = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 2, 1)).toISOString().slice(0, 7)
    month = back(now)
    older = back(month)
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
    M = mongoose.models
    const { generateAccessToken } = await import('../src/utils/token.js')
    for (const [i, [key, role]] of [['owner', 'BUSINESS_OWNER'], ['asha', 'PROPERTY_MANAGER'], ['meera', 'ACCOUNTANT'], ['stranger', 'BUSINESS_OWNER']].entries()) {
      ids[key] = (await M.User.create({ name: key, role, phone: `910000030${i}`, status: 'ACTIVE' }))._id
    }
    org = (await M.Organization.create({ name: 'Month', owner: ids.owner }))._id
    const other = await M.Organization.create({ name: 'Other', owner: ids.stranger })
    await M.User.updateMany({}, { organization: org })
    await M.User.updateOne({ _id: ids.stranger }, { organization: other._id })
    const place = (name) => M.Property.collection.insertOne({ organization: org, name, status: 'ACTIVE' }).then((r) => r.insertedId)
    ;[A, B] = [await place('A'), await place('B')]
    await M.Accountant.collection.insertOne({ organization: org, user: ids.meera, name: 'meera', phone: '9100000302', properties: [A], status: 'ACTIVE' })
    tenant = (await M.Tenant.collection.insertOne({ organization: org, property: A, name: 'Kiran', phone: '9100000399', status: 'ACTIVE' })).insertedId
    due = (await M.RentDue.collection.insertOne({ organization: org, property: A, tenant, rentPlan: new mongoose.Types.ObjectId(), allocation: new mongoose.Types.ObjectId(), billingMonth: month, dueDate: at(day(month, '01')), amount: 9000, paidAmount: 0, status: 'OVERDUE', adjustments: [], credits: [] })).insertedId
    for (const key of Object.keys(ids)) who[key] = generateAccessToken(await M.User.findById(ids[key]))
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => { server?.close(); await mongoose?.disconnect() })

  it('waits until everything is checked', async () => {
    await spend({ amount: 700 })
    const { payment } = await ok('owner', 'POST', '/payments', pay({ amount: 6000 }))
    const seen = await one()
    assert.deepEqual([seen.phase, seen.status, seen.must.map((m) => [m.kind, m.count])], ['ENDED', 'OPEN', [['EXPENSES', 1], ['PAYMENTS', 1]]])
    assert.equal((await step('meera', 'send')).status, 409)
    await ok('owner', 'POST', `/payments/${payment._id}/verify`)
    await check()
    const ready = await one()
    assert.deepEqual([ready.must, ready.figures.income, ready.figures.spent.total, ready.figures.left, ready.figures.bills.left], [[], 6000, 700, 5300, 3000])
  })

  it('is only for the right people and months', async () => {
    assert.equal((await step('owner', 'send')).status, 403)
    assert.equal((await step('meera', 'approve')).status, 403)
    assert.equal((await step('meera', 'send', {}, month, [B])).status, 403)
    assert.equal((await step('meera', 'send', {}, now)).status, 409, 'still running')
    assert.equal((await step('meera', 'send', {}, '2019-05')).status, 409, 'before the start')
    assert.equal((await call('asha', 'GET', '/accounts/months')).status, 403)
    assert.equal((await call('stranger', 'GET', `/accounts/months/${month}/${A}`)).status, 403)
    assert.equal((await call('stranger', 'POST', `/accounts/months/${month}/approve`, { propertyIds: [A] })).status, 403)
    assert.equal((await ok('meera', 'GET', '/accounts/months')).month, month)
  })

  it('locks the month while it waits, sent twice at once only once', async () => {
    const both = await Promise.all([step('meera', 'send', { note: 'All good' }), step('meera', 'send')])
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409])
    assert.equal((await M.MonthClose.findOne({ property: A, month })).history.length, 1)
    const refused = await call('owner', 'POST', '/payments', pay())
    assert.equal(refused.status, 409)
    assert.match(refused.message, /waiting for the owner/)
    assert.equal((await step('owner', 'send-back')).status, 400, 'a reason is needed')
    await step('owner', 'send-back', { note: 'Look at milk' })
    assert.equal((await one()).status, 'OPEN')
    assert.equal((await step('meera', 'send')).status, 200)
    assert.equal((await step('meera', 'take-back')).status, 200)
    assert.equal((await step('meera', 'send')).status, 200)
    assert.equal((await step('owner', 'approve')).status, 200)
    assert.equal((await step('owner', 'approve')).status, 409)
    assert.equal((await step('meera', 'take-back')).status, 409)
  })

  it('keeps every kind of money entry out of a closed month', async () => {
    const old = day(month)
    const expense = await M.Expense.findOne({ property: A })
    const fresh = await spend({ expenseDate: at(today), amount: 50 })
    const payment = await M.Payment.findOne({ tenant })
    const body = { propertyId: String(A), category: 'MILK', amount: 5, paymentMethod: 'CASH', expenseDate: old }
    const closed = async (label, result) => { const r = await result; assert.equal(r.status, 409, `${label}: ${r.status} ${r.message}`); assert.match(r.message, /closed/, label) }
    const employee = await M.Employee.create({ organization: org, property: A, name: 'Ravi', designation: 'COOK', payType: 'MONTHLY', salary: 5000, joinDate: '2020-01-01', phone: '9100000388' })
    const payroll = await M.Payroll.create({ organization: org, property: A, employee: employee._id, month, payType: 'MONTHLY', baseSalary: 5000, daysInMonth: 30, netPay: 5000 })
    await closed('new expense', call('owner', 'POST', '/expenses', { ...body }))
    await closed('move an expense in', call('owner', 'PUT', `/expenses/${fresh._id}`, { expenseDate: old }))
    await closed('move an expense out', call('owner', 'PUT', `/expenses/${expense._id}`, { expenseDate: today }))
    await closed('void', call('owner', 'POST', `/expenses/${expense._id}/void`, { reason: 'wrong' }))
    await closed('payment', call('owner', 'POST', '/payments', pay()))
    await closed('correct a payment', call('owner', 'PATCH', `/payments/${payment._id}/correct`, { amount: 5000, method: 'CASH', paymentDate: at(today).toISOString(), reason: 'typed wrong' }))
    await closed('remove a payment', call('owner', 'POST', `/payments/${payment._id}/remove`, { reason: 'typed wrong' }))
    await closed('security', call('owner', 'PUT', `/deposits/tenant/${tenant}`, { amount: 3000, receivedOn: old, method: 'CASH' }))
    await closed('advance', call('owner', 'POST', `/advances/tenant/${tenant}`, { amount: 300, method: 'CASH', receivedOn: old }))
    await closed('salary', call('owner', 'POST', `/payroll/${payroll._id}/pay`, { method: 'CASH', paidOn: old }))
    await closed('salary advance', call('owner', 'POST', '/payroll/adjustments', { employeeId: String(employee._id), type: 'ADVANCE', amount: 100, date: old }))
    await closed('uncheck', call('meera', 'POST', `/accounts/expenses/${expense._id}/uncheck`))
    await closed('question', call('meera', 'POST', '/accounts/questions', { kind: 'EXPENSE', expenseId: String(expense._id), text: 'Why?' }))
    assert.deepEqual((await one()).changed, [])
    // A missing detail that is not money, and rent that comes today for that month, are still welcome.
    await ok('owner', 'PUT', `/expenses/${expense._id}`, { description: 'Two packets' })
    const { payment: late } = await ok('owner', 'POST', '/payments', pay({ amount: 1000, paymentDate: at(today).toISOString() }))
    await ok('owner', 'POST', `/payments/${late._id}/verify`)
    const after = await one('owner')
    assert.deepEqual([after.changed, after.figures.bills.left, after.now.bills.left], [[], 3000, 2000])
  })

  it('shows it when figures no longer agree, and gives the CA the rows', async () => {
    await M.Expense.updateOne({ property: A, amount: 700 }, { amount: 750 })
    assert.deepEqual((await one()).changed, [{ kind: 'SPENT', before: 700, now: 750 }])
    await M.Expense.updateOne({ property: A, amount: 750 }, { amount: 700 })
    const file = await ok('meera', 'GET', `/accounts/months/${month}/export`)
    assert.deepEqual([file.properties.map((p) => [p.name, p.status]), file.rent.length, file.bills[0].name, file.expenses[0].amount, file.salaries[0].name], [[['A', 'CLOSED']], 1, 'Kiran', 700, 'Ravi'])
    assert.ok(!JSON.stringify(file).includes('91000003'), 'no phone numbers')
    assert.equal((await ok('meera', 'GET', '/accounts/home')).closing.closed, 1)
  })

  it('opens again only for the owner, latest month first', async () => {
    await M.MonthClose.collection.insertOne({ organization: org, property: A, month: older, status: 'CLOSED', figures: (await one()).figures, open: [], history: [] })
    const wait = await step('owner', 'reopen', { note: 'Forgot one' }, older)
    assert.deepEqual([wait.status, /first/.test(wait.message)], [409, true])
    assert.equal((await step('meera', 'reopen', { note: 'Forgot one' })).status, 403)
    assert.equal((await step('owner', 'reopen', { note: 'Forgot one' })).status, 200)
    await spend({ amount: 10 })
    assert.deepEqual([(await one()).status, (await one()).figures.spent.total], ['OPEN', 710])
  })
})
