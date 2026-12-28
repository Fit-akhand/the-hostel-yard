// Matching the bank statement, over HTTP.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_bank'; return u.toString() })()

describe('bank statement', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, org, A, B, account, today, month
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
  const at = () => new Date(`${today}T10:00:00+05:30`)
  const spend = (extra) => M.Expense.create({ organization: org, property: A, category: 'GROCERY', paymentMethod: 'UPI', expenseDate: at(), recordedBy: ids.asha, ...extra })
  const line = (direction, amount, ...refs) => ({ day: today, direction, amount, refs })
  const send = (lines, as = 'meera') => call(as, 'POST', '/accounts/bank/statements', { accountId: account, lines })
  const bank = (show = 'ALL') => ok('meera', 'GET', `/accounts/bank?month=${month}&show=${show}`)
  const byAmount = async (amount) => (await bank()).lines.find((l) => l.amount === amount)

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
    const { generateAccessToken } = await import('../src/utils/token.js')
    for (const [i, [key, role]] of [['owner', 'BUSINESS_OWNER'], ['asha', 'PROPERTY_MANAGER'], ['meera', 'ACCOUNTANT'], ['stranger', 'BUSINESS_OWNER']].entries()) {
      ids[key] = (await M.User.create({ name: key, role, phone: `910000020${i}`, status: 'ACTIVE' }))._id
    }
    org = (await M.Organization.create({ name: 'Bank', owner: ids.owner }))._id
    const other = await M.Organization.create({ name: 'Other', owner: ids.stranger })
    await M.User.updateMany({}, { organization: org })
    await M.User.updateOne({ _id: ids.stranger }, { organization: other._id })
    const place = (name) => M.Property.collection.insertOne({ organization: org, name, status: 'ACTIVE' }).then((r) => r.insertedId)
    ;[A, B] = [await place('A'), await place('B')]
    await M.PropertyManagerAssignment.collection.insertOne({ organization: org, property: A, manager: ids.asha, status: 'ACTIVE' })
    await M.Accountant.collection.insertOne({ organization: org, user: ids.meera, name: 'meera', phone: '9100000202', properties: [A], status: 'ACTIVE' })
    for (const key of Object.keys(ids)) who[key] = generateAccessToken(await M.User.findById(ids[key]))
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => { server?.close(); await mongoose?.disconnect() })

  it('lets the owner name the accounts, without a number', async () => {
    assert.equal((await call('meera', 'POST', '/accounts/bank/accounts', { name: 'HDFC main' })).status, 403)
    assert.equal((await call('owner', 'POST', '/accounts/bank/accounts', { name: 'HDFC 5010 0012 3456' })).status, 400)
    account = (await ok('owner', 'POST', '/accounts/bank/accounts', { name: 'HDFC main' }))._id
    assert.equal((await call('owner', 'POST', '/accounts/bank/accounts', { name: 'HDFC main' })).status, 409)
    assert.equal((await call('stranger', 'PUT', `/accounts/bank/accounts/${account}`, { active: false })).status, 404)
    assert.equal((await call('asha', 'GET', '/accounts/bank')).status, 403)
    assert.equal((await call('stranger', 'POST', '/accounts/bank/statements', { accountId: account, lines: [line('IN', 5)] })).status, 404)
  })

  it('matches by number, says what is left, and never saves a line twice', async () => {
    const tenant = (await M.Tenant.collection.insertOne({ organization: org, property: A, name: 'Kiran' })).insertedId
    await M.Payment.collection.insertOne({ organization: org, property: A, tenant, amount: 6000, method: 'UPI', status: 'VERIFIED', paymentDate: at(), transactionReference: '312345678901' })
    await M.Deposit.collection.insertOne({ organization: org, property: A, tenant, amount: 3000, receivedOn: today, receipts: [{ _id: new mongoose.Types.ObjectId(), amount: 3000, method: 'UPI', reference: 'UTR 312345678901', receivedOn: today }], status: 'HELD' })
    await spend({ amount: 700, reference: '412345678901' })
    await spend({ amount: 950, property: B, reference: '512345678901' })
    await spend({ amount: 40, paymentMethod: 'CASH' })
    await spend({ amount: 333 })
    const lines = [line('IN', 9000, '0000312345678901'), line('OUT', 750, '412345678901'), line('OUT', 950, '512345678901'), line('OUT', 17.7), line('IN', 2500, '612345678901')]
    const both = await Promise.all([send(lines), send(lines)])
    assert.ok(both.some((r) => r.status === 201), JSON.stringify(both))
    assert.equal(await M.BankLine.countDocuments(), 5)
    assert.equal((await send(lines)).data.added, 0)

    const data = await bank()
    const seen = Object.fromEntries(data.lines.map((l) => [l.amount, [l.state, l.entries.map((e) => e.about || e.property)]]))
    assert.deepEqual(seen, { 9000: ['MATCHED', ['Kiran', 'Kiran']], 750: ['DIFFERENT', ['GROCERY']], 950: ['MATCHED', ['Another property']], 17.7: ['MISSING', []], 2500: ['MISSING', []] })
    assert.deepEqual(data.notInBank.map((e) => e.amount), [333], 'cash is not looked for')
    assert.equal(data.totals.left.count, 3)
    const home = await ok('meera', 'GET', `/accounts/home?month=${month}`)
    assert.deepEqual([home.bank.left.count, home.bank.notInBank.count, home.bank.uploaded], [3, 1, true])
    assert.equal((await ok('stranger', 'GET', '/accounts/bank')).lines.length, 0)
  })

  it('refuses days still to come and files that are too old', async () => {
    assert.equal((await send([{ ...line('IN', 5), day: '2099-01-01' }])).status, 400)
    assert.equal((await send([{ ...line('IN', 5), day: '2019-01-01' }])).status, 400)
    assert.equal((await send([{ ...line('IN', 5), day: '2027-02-31' }])).status, 400)
  })

  it('clears a line by itself once the money is entered', async () => {
    await spend({ amount: 750, reference: '412345678901' }) // entered again, with the right amount
    assert.equal((await byAmount(750)).state, 'MATCHED')
  })

  it('matches what a person chooses, only when it adds up and is free', async () => {
    await send([line('OUT', 333)])
    const l = await byAmount(333)
    assert.deepEqual([l.state, l.maybe.length], ['MISSING', 1])
    const link = (id, keys, as = 'meera') => call(as, 'POST', `/accounts/bank/lines/${id}/link`, { keys })
    const wrong = (await ok('meera', 'GET', `/accounts/bank/lines/${l._id}`)).choices.find((e) => e.amount !== 333)
    if (wrong) assert.equal((await link(l._id, [wrong.key])).status, 400)
    assert.equal((await link(l._id, [l.maybe[0].key], 'stranger')).status, 404)
    assert.equal((await link(l._id, ['EXPENSE:nothing'])).status, 409)
    assert.equal((await link(l._id, [l.maybe[0].key])).status, 200)
    assert.deepEqual([(await byAmount(333)).state, (await bank()).notInBank.some((e) => e.amount === 333)], ['MATCHED', false])
    await M.Expense.updateOne({ amount: 333 }, { amount: 300 })
    const after = await byAmount(333)
    assert.deepEqual([after.state, after.changed], ['MISSING', true])
    await M.Expense.updateOne({ amount: 300 }, { amount: 333 })
  })

  it('takes a reason or a question, and both can be settled', async () => {
    const charge = await byAmount(17.7)
    const explain = (id, body) => call('meera', 'POST', `/accounts/bank/lines/${id}/explain`, body)
    assert.equal((await explain(charge._id, { reason: 'CASH_DEPOSITED' })).status, 400, 'not for money out')
    assert.equal((await explain(charge._id, { reason: 'OTHER' })).status, 400)
    assert.equal((await explain(charge._id, { reason: 'BANK_CHARGE' })).data.state, 'EXPLAINED')
    assert.equal((await ok('meera', 'POST', `/accounts/bank/lines/${charge._id}/reset`)).state, 'MISSING')

    const unknown = await byAmount(2500)
    const question = await ok('meera', 'POST', '/accounts/questions', { kind: 'BANK', lineId: unknown._id, userId: String(ids.asha), text: 'Who paid this?' })
    assert.deepEqual([question.toName, /2,500 came in/.test(question.about)], ['asha', true])
    assert.equal((await ok('asha', 'GET', '/accounts/questions')).open, 1)
    await ok('asha', 'POST', `/accounts/questions/${question._id}/answer`, { text: 'The owner sent it' })
    assert.equal((await byAmount(2500)).question, 'ANSWERED')
    await explain(unknown._id, { reason: 'OWNER_MONEY' })
    assert.equal((await ok('meera', 'GET', '/accounts/questions')).questions.length, 0)
  })

  it('removes a statement; lines on another one stay, and so does the money in the app', async () => {
    const before = await M.Expense.countDocuments()
    const { statementId } = (await send([line('IN', 2500, '612345678901'), line('IN', 1, '712345678901')])).data
    assert.equal((await call('stranger', 'DELETE', `/accounts/bank/statements/${statementId}`)).status, 404)
    assert.equal((await ok('meera', 'DELETE', `/accounts/bank/statements/${statementId}`)).removed, 1)
    assert.equal((await byAmount(2500)).state, 'EXPLAINED')
    for (const s of (await bank()).statements) await ok('owner', 'DELETE', `/accounts/bank/statements/${s._id}`)
    assert.deepEqual([await M.BankLine.countDocuments(), await M.Expense.countDocuments()], [0, before])
  })
})
