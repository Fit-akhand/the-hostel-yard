// Rent reminders by hand and the meal count, over HTTP. Uses its own throwaway database.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_remind'; return u.toString() })()

describe('reminders and meals', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, today, addDays, at, property, other, runDailyJobs
  const who = {}
  const ids = {}
  const people = {}
  const call = async (as, method, path, body) => {
    const response = await fetch(`${base}/api${path}`, { method, headers: { cookie: `accessToken=${who[as]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message}`)
    return result.data
  }
  const due = (tenant, month, days, amount, extra = {}) => ({ ...at, tenant, rentPlan: new mongoose.Types.ObjectId(), allocation: new mongoose.Types.ObjectId(), billingMonth: month, amount, paidAmount: 0, dueDate: new Date(addDays(today, days)), status: days < 0 ? 'OVERDUE' : 'PENDING', ...extra })

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/)
    Object.assign(process.env, { JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console' })
    const { default: app } = await import('../src/app.js')
    ;({ runDailyJobs } = await import('../src/jobs/dailyJobs.js'))
    const rules = await import('../src/utils/passRules.js')
    addDays = rules.addDays
    today = rules.todayInIndia()
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
    M = mongoose.models
    const { generateAccessToken } = await import('../src/utils/token.js')
    for (const [i, [key, role]] of [['owner', 'BUSINESS_OWNER'], ['asha', 'PROPERTY_MANAGER'], ['viewer', 'PROPERTY_MANAGER'], ['ravi', 'TENANT'], ['stranger', 'BUSINESS_OWNER']].entries()) {
      ids[key] = (await M.User.create({ name: key, role, phone: `910000000${i}`, status: 'ACTIVE' }))._id
    }
    const org = await M.Organization.create({ name: 'Remind', owner: ids.owner })
    const elsewhere = await M.Organization.create({ name: 'Other', owner: ids.stranger })
    await M.User.updateMany({}, { organization: org._id })
    await M.User.updateOne({ _id: ids.stranger }, { organization: elsewhere._id })
    const house = (name) => ({ organization: org._id, name, type: 'PG', address: '1 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' })
    property = (await M.Property.create(house('A')))._id
    other = (await M.Property.create(house('B')))._id
    at = { organization: org._id, property }
    await M.PropertyManagerAssignment.create([
      { manager: ids.asha, property, assignedBy: ids.owner, permissions: ['COLLECT_RENT'] },
      { manager: ids.viewer, property, assignedBy: ids.owner, permissions: ['VIEW_DUES'] },
    ])
    const add = async (key, extra = {}) => { people[key] = (await M.Tenant.create({ ...at, name: `${key} Test`, phone: `98000000${10 + Object.keys(people).length}`, gender: 'MALE', moveInDate: new Date('2026-01-01'), ...extra }))._id }
    await add('Ravi', { user: ids.ravi })
    await add('Late')
    await add('Soon')
    await add('Paid')
    await add('Away', { property: other })
    await add('Gone', { status: 'LEFT' })
    await add('Leaving', { status: 'NOTICE_PERIOD', expectedMoveOutDate: new Date(today) })
    await add('Coming', { moveInDate: new Date(addDays(today, 3)) })
    for (const key of Object.keys(ids)) who[key] = generateAccessToken(await M.User.findById(ids[key]))
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => { server?.close(); await mongoose?.disconnect() })

  it('lists one line per resident: late bills together, waiting payments held back', async () => {
    await M.NotificationSettings.create({ organization: at.organization, channels: { whatsapp: true } })
    await M.RentDue.create([
      due(people.Ravi, '2026-10', -40, 8000), due(people.Ravi, '2026-11', -10, 8000, { paidAmount: 3000, status: 'PARTIAL' }), due(people.Ravi, '2026-12', 5, 8000),
      due(people.Late, '2026-11', -1, 7000), due(people.Soon, '2026-12', 0, 6000), due(people.Paid, '2026-11', -5, 5000),
      due(people.Away, '2026-11', -5, 4000, { property: other }), due(people.Gone, '2026-11', -5, 4000),
    ])
    await M.Payment.create({ ...at, tenant: people.Paid, rentDue: new mongoose.Types.ObjectId(), amount: 5000, method: 'UPI', status: 'PENDING', paymentDate: new Date(), recordedBy: ids.owner })
    const { people: list, channels } = await ok('asha', 'GET', '/rent/reminders')
    assert.deepEqual(channels, ['WHATSAPP'])
    assert.deepEqual(list.map((p) => [p.name, p.balance, p.months.length, p.days, p.state]), [
      ['Ravi Test', 13000, 2, -40, 'READY'], ['Paid Test', 5000, 1, -5, 'TO_VERIFY'], ['Late Test', 7000, 1, -1, 'READY'], ['Soon Test', 6000, 1, 0, 'READY'],
    ])
    assert.equal((await ok('owner', 'GET', '/rent/reminders')).people.length, 5)
    for (const as of ['viewer', 'ravi']) assert.equal((await call(as, 'GET', '/rent/reminders')).status, 403)
    assert.equal((await call('asha', 'GET', `/rent/reminders?propertyId=${other}`)).status, 403)
  })

  it('sends once a day, also when the daily job runs afterwards', async () => {
    const all = Object.values(people).map(String)
    assert.equal((await call('viewer', 'POST', '/rent/reminders', { tenantIds: all })).status, 403)
    assert.deepEqual((await ok('stranger', 'POST', '/rent/reminders', { tenantIds: all }).catch(() => ({ results: [] }))).results, [])
    const { results } = await ok('asha', 'POST', '/rent/reminders', { tenantIds: [people.Ravi, people.Soon, people.Paid, people.Away] })
    assert.deepEqual(results.map((r) => [r.name, r.result]).sort(), [['Paid Test', 'TO_VERIFY'], ['Ravi Test', 'SENT'], ['Soon Test', 'SENT']])
    const [log] = await M.MessageLog.find({ tenant: people.Ravi })
    assert.equal(log.type, 'RENT_OVERDUE')
    assert.match(log.body, /13,000/)
    assert.equal(await M.Notification.countDocuments({ recipient: ids.ravi, type: 'RENT_OVERDUE' }), 1)
    assert.equal((await ok('owner', 'POST', '/rent/reminders', { tenantIds: [people.Ravi] })).results[0].result, 'REMINDED')

    await runDailyJobs({ organizationId: at.organization })
    assert.equal(await M.MessageLog.countDocuments({ tenant: people.Ravi }), 1)
    assert.equal(await M.Notification.countDocuments({ recipient: ids.ravi, type: 'RENT_OVERDUE' }), 1)
    assert.equal(await M.MessageLog.countDocuments({ tenant: people.Late }), 1)
    // and the other way round: whoever the job reminded is not sent another by hand
    assert.equal((await ok('owner', 'POST', '/rent/reminders', { tenantIds: [people.Late] })).results[0].result, 'REMINDED')
  })

  it('lets a failed message be tried again, and stops when reminders are switched off', async () => {
    await M.MessageLog.updateMany({ tenant: people.Soon }, { status: 'FAILED' })
    assert.equal((await ok('asha', 'POST', '/rent/reminders', { tenantIds: [people.Soon] })).results[0].result, 'SENT')
    await M.NotificationSettings.updateOne({ organization: at.organization }, { 'rent.enabled': false })
    assert.equal((await ok('asha', 'GET', '/rent/reminders')).on, false)
    assert.equal((await call('asha', 'POST', '/rent/reminders', { tenantIds: [people.Soon] })).status, 409)
  })

  it('counts who eats, less the meals residents said no to', async () => {
    const tomorrow = addDays(today, 1)
    assert.deepEqual((await ok('ravi', 'GET', '/me/meals')).days, [])
    const days = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
    await M.FoodMenu.create({ ...at, meals: ['BREAKFAST', 'LUNCH', 'DINNER'], entries: days.flatMap((day) => [{ day, meal: 'BREAKFAST', items: 'Poha' }, { day, meal: 'DINNER', items: `Dal ${day}` }]) })
    assert.equal((await ok('ravi', 'GET', '/me/meals')).days.length, 7)
    const saved = await ok('ravi', 'PUT', '/me/meals', { day: tomorrow, skip: ['DINNER', 'LUNCH'] })
    assert.deepEqual(saved.days[0].meals.map((m) => [m.meal, m.skipped]), [['BREAKFAST', false], ['DINNER', true]])
    for (const day of [today, addDays(today, 8), addDays(today, -1)]) assert.ok((await call('ravi', 'PUT', '/me/meals', { day, skip: [] })).status >= 400)

    // Ravi, Late, Soon and Paid live there tomorrow; Leaving goes today, Coming arrives in 3 days
    const count = await ok('asha', 'GET', `/food-menu/${property}/count`)
    assert.equal(count.day, tomorrow)
    assert.equal(count.residents, 4)
    assert.deepEqual(count.meals.map((m) => [m.meal, m.eating, m.notEating.map((n) => n.name)]), [['BREAKFAST', 4, []], ['DINNER', 3, ['Ravi Test']]])
    assert.match(count.meals[1].items, /^Dal /)
    assert.equal((await ok('asha', 'GET', `/food-menu/${property}/count?day=${today}`)).residents, 5)
    assert.equal((await ok('asha', 'GET', `/food-menu/${property}/count?day=${addDays(today, 3)}`)).residents, 5)

    await ok('ravi', 'PUT', '/me/meals', { day: tomorrow, skip: [] })
    assert.equal(await M.MealSkip.countDocuments(), 0)
    for (const as of ['ravi', 'stranger']) assert.ok((await call(as, 'GET', `/food-menu/${property}/count`)).status >= 400)
    assert.equal((await call('asha', 'GET', '/me/meals')).status, 403)
    assert.equal((await call('asha', 'GET', `/food-menu/${other}/count`)).status, 403)
  })
})
