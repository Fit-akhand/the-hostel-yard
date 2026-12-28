// The accountant, over HTTP: joining, what they may open, checks, questions and cash counts.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_accounts'; return u.toString() })()

describe('accountant', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, today, month, org, A, B, accountantId, generateAccessToken
  const who = {}
  const ids = {}
  const call = async (as, method, path, body) => {
    const form = body instanceof FormData
    const response = await fetch(`${base}/api${path}`, { method, headers: { cookie: `accessToken=${who[as]}`, ...(form ? {} : { 'content-type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body) })
    return { status: response.status, ...(await response.clone().json().catch(() => ({}))), response }
  }
  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message} ${JSON.stringify(result.errors || '')}`)
    return result.data
  }
  const spend = (extra = {}) => M.Expense.create({ organization: org, property: A, category: 'MILK', amount: 800, paymentMethod: 'CASH', expenseDate: new Date(), paidByName: 'asha', paidByUser: ids.asha, recordedBy: ids.asha, ...extra })
  const person = { name: 'Meera Accounts', phone: '9811100022', email: '', propertyIds: [] }
  const tokenIn = (link) => link.split('/').pop()

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/)
    Object.assign(process.env, { JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console', CLOUDINARY_CLOUD_NAME: '', ACCOUNTS_FROM: '2020-01-01' })
    const { default: app } = await import('../src/app.js')
    today = (await import('../src/utils/passRules.js')).todayInIndia()
    month = today.slice(0, 7)
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
    M = mongoose.models
    ;({ generateAccessToken } = await import('../src/utils/token.js'))
    for (const [i, [key, role]] of [['owner', 'BUSINESS_OWNER'], ['asha', 'PROPERTY_MANAGER'], ['vikas', 'PROPERTY_MANAGER'], ['stranger', 'BUSINESS_OWNER']].entries()) {
      ids[key] = (await M.User.create({ name: key, role, phone: `910000010${i}`, status: 'ACTIVE' }))._id
    }
    org = (await M.Organization.create({ name: 'Accounts', owner: ids.owner }))._id
    const other = await M.Organization.create({ name: 'Other', owner: ids.stranger })
    await M.User.updateMany({}, { organization: org })
    await M.User.updateOne({ _id: ids.stranger }, { organization: other._id })
    const place = (name, organization = org) => M.Property.create({ organization, name, type: 'PG', address: '1 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' }).then((p) => p._id)
    ;[A, B] = [await place('A'), await place('B')]
    const all = ['VIEW_EXPENSES', 'ADD_EXPENSES', 'EDIT_EXPENSES', 'REMOVE_EXPENSES']
    await M.PropertyManagerAssignment.create({ manager: ids.asha, property: A, assignedBy: ids.owner, permissions: all, status: 'ACTIVE' })
    await M.PropertyManagerAssignment.create({ manager: ids.asha, property: B, assignedBy: ids.owner, permissions: all, status: 'ACTIVE' })
    await M.PropertyManagerAssignment.create({ manager: ids.vikas, property: B, assignedBy: ids.owner, permissions: all, status: 'ACTIVE' })
    for (const key of Object.keys(ids)) who[key] = generateAccessToken(await M.User.findById(ids[key]))
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => { server?.close(); await mongoose?.disconnect() })

  it('joins through a link that works once', async () => {
    person.propertyIds = [String(A)]
    assert.equal((await call('asha', 'POST', '/accountants', person)).status, 403)
    assert.equal((await call('stranger', 'POST', '/accountants', person)).status, 400, 'not their property')
    assert.equal((await call('owner', 'POST', '/accountants', { ...person, propertyIds: [] })).status, 400)
    assert.equal((await call('owner', 'POST', '/accountants', { ...person, phone: '9100000101' })).status, 409, 'a manager has this number')
    const first = await ok('owner', 'POST', '/accountants', person)
    accountantId = first.accountant._id
    assert.equal((await call('owner', 'POST', '/accountants', person)).status, 409)
    const { invitationLink } = await ok('owner', 'POST', `/accountants/${accountantId}/link`)
    const password = { password: 'made-up-pass-1', confirmPassword: 'made-up-pass-1' }
    assert.equal((await call('x', 'POST', `/accountants/invitations/${tokenIn(first.invitationLink)}/activate`, password)).status, 404, 'the older link')
    const token = tokenIn(invitationLink)
    assert.deepEqual(await ok('x', 'GET', `/accountants/invitations/${token}`), { name: person.name, properties: ['A'] })
    const both = await Promise.all([1, 2].map(() => call('x', 'POST', `/accountants/invitations/${token}/activate`, password)))
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 404])
    const user = await M.User.findOne({ role: 'ACCOUNTANT' })
    assert.equal(await M.User.countDocuments({ role: 'ACCOUNTANT' }), 1)
    ids.meera = user._id
    who.meera = generateAccessToken(user)
    assert.equal((await call('x', 'POST', '/auth/login', { identifier: person.phone, password: password.password })).status, 200)
    assert.doesNotMatch(JSON.stringify(await ok('owner', 'GET', '/accountants')), /linkHash/)
  })

  it('opens nothing but the accounts', async () => {
    // Every address the app serves, so that a new screen is closed to the accountant until it is opened on purpose.
    const mounts = [...readFileSync(new URL('../src/app.js', import.meta.url), 'utf8').matchAll(/app\.use\(\s*'(\/api\/[a-z-]+)'/g)].map((m) => m[1])
    assert.ok(mounts.length > 35)
    const open = ['/api/auth', '/api/accounts', '/api/notifications', '/api/jobs', '/api/public']
    for (const path of new Set(mounts.filter((m) => !open.includes(m)))) {
      const { status } = await call('meera', 'GET', path.slice(4))
      assert.ok([403, 404].includes(status), `${path} -> ${status}`)
    }
    const expense = await spend()
    for (const [method, path] of [['GET', '/tenants'], ['GET', '/expenses'], ['PUT', `/expenses/${expense._id}`], ['POST', `/expenses/${expense._id}/void`], ['GET', `/expenses/${expense._id}/bill`], ['GET', '/payments'], ['GET', '/dashboard/home'], ['GET', '/reports/summary'], ['GET', `/cash/${ids.asha}`], ['POST', '/cash/handovers'], ['GET', '/accountants'], ['GET', '/properties'], ['GET', '/auth/owner-test']]) {
      assert.equal((await call('meera', method, path, method === 'GET' ? undefined : { amount: 1 })).status, 403, `${method} ${path}`)
    }
    await M.Expense.deleteMany({})
    assert.ok(readdirSync(new URL('../src/routes', import.meta.url)).length > 30)
  })

  it('checks only what was on the screen, in the chosen properties', async () => {
    const mine = await spend()
    const again = await spend()
    const online = await spend({ amount: 300, paymentMethod: 'UPI', category: 'GAS' })
    const elsewhere = await spend({ property: B })
    const gone = await spend({ amount: 77, status: 'VOIDED' })
    const list = await ok('meera', 'GET', `/accounts/expenses?month=${month}&show=ALL`)
    assert.equal(list.expenses.length, 3)
    assert.deepEqual([list.totals.noBill, list.totals.noReference, list.totals.twice, list.totals.voided], [2, 1, 2, 1])
    assert.equal((await call('meera', 'GET', `/accounts/expenses?propertyId=${B}`)).status, 403)
    assert.equal((await call('meera', 'GET', `/accounts/expenses/${elsewhere._id}`)).status, 404)
    assert.equal((await call('asha', 'GET', '/accounts/expenses')).status, 403)
    const entry = (e) => ({ id: String(e._id), version: list.expenses.find((x) => x._id === String(e._id))?.version || 'x' })
    assert.equal((await call('owner', 'POST', '/accounts/expenses/check', { entries: [entry(mine)] })).status, 403, 'only the accountant')
    assert.equal((await call('meera', 'POST', '/accounts/expenses/check', { entries: [entry(elsewhere), entry(gone)] })).status, 409)
    // Changed by the manager while the accountant was looking.
    await ok('asha', 'PUT', `/expenses/${again._id}`, { amount: 850 })
    assert.deepEqual(await ok('meera', 'POST', '/accounts/expenses/check', { entries: [entry(mine), entry(again)] }), { checked: 1, changed: 1 })
    assert.equal((await ok('asha', 'GET', `/expenses/${mine._id}`)).expense.account.checked.byName, person.name)
    // A transaction number does not undo a check, a new amount does.
    await ok('meera', 'POST', '/accounts/expenses/check', { entries: [entry(online)] })
    await ok('asha', 'PUT', `/expenses/${online._id}`, { reference: 'MADEUP1' })
    assert.ok((await ok('meera', 'GET', `/accounts/expenses/${online._id}`)).checked)
    await ok('asha', 'PUT', `/expenses/${mine._id}`, { amount: 900 })
    const now = await ok('meera', 'GET', `/accounts/expenses/${mine._id}`)
    assert.deepEqual([now.checked, now.changedAfterCheck], [null, true])
    await ok('meera', 'POST', `/accounts/expenses/${online._id}/uncheck`)
    const home = await ok('meera', 'GET', `/accounts/home?month=${month}`)
    assert.deepEqual([home.expenses.all.count, home.expenses.checked.count, home.properties.length], [3, 0, 1])
  })

  it('keeps the bill private, and fixed once checked', async () => {
    const expense = await spend({ amount: 1200 })
    const bill = () => { const f = new FormData(); f.append('file', new Blob([Buffer.from('made up')], { type: 'image/png' }), 'bill.png'); return f }
    assert.equal((await call('vikas', 'POST', `/expenses/${expense._id}/bill`, bill())).status, 403)
    await ok('asha', 'POST', `/expenses/${expense._id}/bill`, bill())
    for (const [as, path] of [['meera', `/accounts/expenses/${expense._id}/bill`], ['asha', `/expenses/${expense._id}/bill`], ['owner', `/expenses/${expense._id}/bill`]]) {
      const { response } = await call(as, 'GET', path)
      assert.equal(await response.text(), 'made up')
    }
    assert.equal((await call('stranger', 'GET', `/expenses/${expense._id}/bill`)).status, 404)
    assert.equal((await call('stranger', 'GET', `/accounts/expenses/${expense._id}/bill`)).status, 404)
    const { version, flags } = await ok('meera', 'GET', `/accounts/expenses/${expense._id}`)
    assert.deepEqual(flags, [])
    await ok('meera', 'POST', '/accounts/expenses/check', { entries: [{ id: String(expense._id), version }] })
    assert.equal((await call('asha', 'POST', `/expenses/${expense._id}/bill`, bill())).status, 409)
  })

  it('asks the manager, who answers; a check settles it', async () => {
    const expense = await spend({ amount: 640, category: 'GROCERY' })
    const ask = (body) => call('meera', 'POST', '/accounts/questions', body)
    const question = (await ask({ kind: 'EXPENSE', expenseId: String(expense._id), text: 'Where is the bill?' })).data
    assert.equal(question.toName, 'asha')
    assert.equal((await ask({ kind: 'EXPENSE', expenseId: String(expense._id), text: 'And who took it?' })).data._id, question._id, 'the same talk')
    assert.equal((await ask({ kind: 'OTHER', propertyId: String(B), text: 'Not my place' })).status, 403)
    assert.equal((await ask({ kind: 'CASH', userId: String(ids.vikas), text: 'Not my manager' })).status, 404)
    assert.equal((await ask({ kind: 'OTHER', propertyId: String(A), text: 'Bank charge 118 is not here' })).data.toName, 'Owner')
    assert.equal((await call('asha', 'POST', '/accounts/questions', { kind: 'EXPENSE', expenseId: String(expense._id), text: 'Hello' })).status, 403)
    assert.equal(await M.Notification.countDocuments({ recipient: ids.asha }), 2)
    assert.equal((await ok('asha', 'GET', '/accounts/questions')).open, 1)
    assert.equal((await ok('vikas', 'GET', '/accounts/questions')).questions.length, 0)
    assert.equal((await ok('owner', 'GET', '/accounts/questions')).open, 2)
    assert.equal((await ok('stranger', 'GET', '/accounts/questions')).open, 0)
    assert.equal((await call('vikas', 'POST', `/accounts/questions/${question._id}/answer`, { text: 'Me?' })).status, 404)
    assert.equal((await call('stranger', 'POST', `/accounts/questions/${question._id}/close`)).status, 404)
    await ok('asha', 'POST', `/accounts/questions/${question._id}/answer`, { text: 'Bill is added now' })
    assert.equal((await call('asha', 'POST', `/accounts/questions/${question._id}/close`)).status, 403)
    assert.equal((await ok('meera', 'GET', '/accounts/questions?status=ANSWERED')).questions[0].messages.length, 3)
    const { version } = await ok('meera', 'GET', `/accounts/expenses/${expense._id}`)
    await ok('meera', 'POST', '/accounts/expenses/check', { entries: [{ id: String(expense._id), version }] })
    assert.equal((await call('asha', 'POST', `/accounts/questions/${question._id}/answer`, { text: 'Too late' })).status, 409)
  })

  it('counts a manager’s cash without changing it', async () => {
    assert.equal((await call('meera', 'POST', `/accounts/cash/${ids.asha}/counts`, { counted: 1 })).status, 409, 'not started')
    await ok('owner', 'PUT', `/cash/${ids.asha}/start`, { from: today, amount: 20000 })
    await ok('owner', 'PUT', `/cash/${ids.vikas}/start`, { from: today, amount: 50 })
    const people = await ok('meera', 'GET', '/accounts/cash')
    assert.deepEqual(people.map((p) => [p.user.name, p.due]), [['asha', true]])
    const { inHand } = people[0]
    const book = await ok('meera', 'POST', `/accounts/cash/${ids.asha}/counts`, { counted: inHand - 200, note: 'Two notes short' })
    assert.deepEqual([book.inHand, book.counts[0].difference], [inHand, -200])
    // Asha also spent in property B: the amount counts, what it was for is not shown.
    assert.equal(book.entries.filter((e) => e.about === 'Another property').length, 1)
    assert.ok(book.entries.every((e) => !('property' in e)))
    assert.equal((await call('meera', 'POST', `/accounts/cash/${ids.asha}/counts`, { counted: inHand - 200 })).status, 409, 'pressed twice')
    assert.equal((await call('owner', 'POST', `/accounts/cash/${ids.asha}/counts`, { counted: 5 })).status, 403)
    assert.equal((await call('meera', 'GET', `/accounts/cash/${ids.vikas}`)).status, 404)
    assert.equal((await ok('asha', 'GET', `/cash/${ids.asha}`)).counts[0].counted, inHand - 200)
    const home = await ok('meera', 'GET', '/accounts/home')
    assert.deepEqual([home.cash.people, home.cash.due, home.cash.different], [1, 0, 1])
  })

  it('only shows expenses from before the start day', async () => {
    const old = await spend({ expenseDate: new Date('2019-12-10T06:00:00Z') })
    const { expenses } = await ok('meera', 'GET', '/accounts/expenses?month=2019-12&show=ALL')
    assert.deepEqual(expenses.map((e) => [e._id, e.viewOnly]), [[String(old._id), true]])
    assert.equal((await call('meera', 'POST', '/accounts/expenses/check', { entries: [{ id: old._id, version: expenses[0].version }] })).status, 409)
    assert.equal((await call('meera', 'POST', '/accounts/questions', { kind: 'EXPENSE', expenseId: old._id, text: 'What was this?' })).status, 409)
    assert.equal(await M.AccountCheck.exists({ entry: old._id }), null)
  })

  it('stops at once when the owner switches the login off or takes a property away', async () => {
    await ok('owner', 'PUT', `/accountants/${accountantId}/properties`, { propertyIds: [String(B)] })
    assert.ok((await ok('meera', 'GET', '/accounts/expenses?show=ALL')).expenses.every((e) => e.property.name === 'B'))
    assert.equal((await call('stranger', 'PUT', `/accountants/${accountantId}/active`, { active: false })).status, 404)
    assert.equal((await call('owner', 'DELETE', `/accountants/${accountantId}`)).status, 409)
    await ok('owner', 'PUT', `/accountants/${accountantId}/active`, { active: false })
    assert.ok([401, 403].includes((await call('meera', 'GET', '/accounts/home')).status))
    assert.equal((await call('owner', 'POST', `/accountants/${accountantId}/link`)).status, 409)
    assert.equal((await call('x', 'POST', '/auth/login', { identifier: person.phone, password: 'made-up-pass-1' })).status, 403)
    await ok('owner', 'PUT', `/accountants/${accountantId}/active`, { active: true })
    assert.equal((await call('x', 'POST', '/auth/login', { identifier: person.phone, password: 'made-up-pass-1' })).status, 200)
  })
})
