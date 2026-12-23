// Long lists, one bill at a time, account deletion, the error log and the health check, over HTTP.
// Uses its own throwaway database next to the one of leadFlow.e2e.test.js.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_lists'; return u.toString() })()

describe('long lists and accounts', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, models
  const who = {}
  const ids = {}
  const call = async (as, method, path, body) => {
    const response = await fetch(`${base}/api${path}`, {
      method, headers: { ...(as ? { cookie: `accessToken=${who[as]}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
    })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message} ${JSON.stringify(result.errors || '')}`)
    return result.data
  }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/)
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console',
      CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '',
    })
    const { default: app } = await import('../src/app.js')
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
    models = mongoose.models
    const { User, Organization, Property, Room, Bed, Tenant, Allocation, RentPlan, RentDue, Payment, PropertyManagerAssignment } = models
    const { generateAccessToken } = await import('../src/utils/token.js')

    let n = 0
    const person = (name, role) => User.create({ name, role, phone: `90000001${String(n++).padStart(2, '0')}`, status: 'ACTIVE' })
    const owner = await person('Owner', 'BUSINESS_OWNER')
    const manager = await person('Manager', 'PROPERTY_MANAGER')
    const idle = await person('Idle', 'PROPERTY_MANAGER')
    const resident = await person('Resident 00', 'TENANT')
    const stranger = await person('Stranger', 'BUSINESS_OWNER')
    const org = await Organization.create({ name: 'Lists', owner: owner._id })
    const other = await Organization.create({ name: 'Other', owner: stranger._id })
    await User.updateMany({}, { organization: org._id })
    await User.updateOne({ _id: stranger._id }, { organization: other._id })
    const place = { organization: org._id, type: 'PG', address: '1 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' }
    const [a, b] = await Property.create([{ ...place, name: 'House A' }, { ...place, name: 'House B' }], { ordered: true })
    await PropertyManagerAssignment.create({ manager: manager._id, property: a._id, assignedBy: owner._id, permissions: ['VIEW_DUES', 'VIEW_PAYMENTS'] })

    // 60 residents in House A and 5 in House B, each with a paid November and an unpaid December of 1000.
    for (let i = 0; i < 65; i++) {
      const property = i < 60 ? a : b
      const at = { organization: org._id, property: property._id }
      const no = String(i).padStart(2, '0')
      const room = await Room.create({ ...at, roomNumber: `5${no}`, floor: 5, type: 'SINGLE', capacity: 1 })
      const bed = await Bed.create({ ...at, room: room._id, bedNumber: 'A' })
      const tenant = await Tenant.create({ ...at, name: `Resident ${no}`, phone: `98000000${no}`, gender: 'MALE', moveInDate: new Date('2026-11-01'), ...(i === 0 ? { user: resident._id } : {}) })
      const allocation = await Allocation.create({ ...at, tenant: tenant._id, room: room._id, bed: bed._id, startDate: new Date('2026-11-01'), allocatedBy: owner._id })
      const plan = await RentPlan.create({ ...at, tenant: tenant._id, allocation: allocation._id, monthlyRent: 1000, dueDay: 1, startDate: new Date('2026-11-01'), createdBy: owner._id })
      const bill = { ...at, tenant: tenant._id, allocation: allocation._id, rentPlan: plan._id, amount: 1000, generatedBy: owner._id }
      const [paid] = await RentDue.create([
        { ...bill, billingMonth: '2026-11', dueDate: new Date('2026-11-01'), paidAmount: 1000, status: 'PAID' },
        { ...bill, billingMonth: '2026-12', dueDate: new Date('2026-12-01'), paidAmount: 0, status: 'OVERDUE' },
      ], { ordered: true })
      await Payment.create({ ...at, tenant: tenant._id, rentDue: paid._id, amount: 1000, method: 'CASH', status: 'VERIFIED', paymentDate: new Date('2026-11-30T18:00:00Z'), recordedBy: owner._id })
      if (i === 0 || i === 64) Object.assign(ids, { [i ? 'inB' : 'inA']: { tenant: String(tenant._id), due: String(paid._id) } })
    }
    Object.assign(ids, { a: String(a._id), b: String(b._id), resident: resident._id })
    for (const [key, user] of Object.entries({ owner, manager, idle, resident, stranger })) who[key] = generateAccessToken(await User.findById(user._id))
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    server?.close()
    await mongoose?.disconnect()
  })

  it('counts security still to come as pending, next to the rent', async () => {
    const [one, two] = await models.Tenant.find({ name: { $in: ['Resident 01', 'Resident 02'] } }).sort({ name: 1 })
    const card = async (tenant, query = '') => (await ok('owner', 'GET', `/tenants/cards${query}`)).tenants.find((t) => t._id === String(tenant._id))
    const home = (as, query = '') => ok(as, 'GET', `/dashboard/home${query}`)
    const put = (tenant, body) => call('owner', 'PUT', `/deposits/tenant/${tenant._id}`, { receivedOn: '2026-12-01', method: 'CASH', ...body })
    const before = await home('owner')
    assert.deepEqual((await card(one)).pending, { amount: 1000, rent: 1000, security: 0, overdue: true })

    assert.equal((await put(one, { amount: 0 })).status, 400, 'nothing received and nothing agreed')
    assert.equal((await put(one, { amount: 500, agreedAmount: 400 })).status, 400)
    assert.equal((await put(one, { amount: 0, agreedAmount: 3000 })).status, 200)
    assert.equal((await put(two, { amount: 1500, agreedAmount: 2000 })).status, 200)
    assert.deepEqual((await card(one)).pending, { amount: 4000, rent: 1000, security: 3000, overdue: true })

    let now = await home('owner')
    assert.deepEqual([now.dues.security - before.dues.security, now.dues.total, now.dues.overdue], [3500, before.dues.total, before.dues.overdue], 'the rent figures stay as they were')
    assert.deepEqual([now.topDues[0].amount, now.topDues[0].security, now.topDues[0].tenant._id], [4000, 3000, String(one._id)])
    assert.equal((await home('owner', '?month=2026-11')).dues.security, 0, 'it belongs to no earlier month')
    // The Rent page and Collect rent show the same pending as the dashboard, on one bill of each resident.
    const listed = (await ok('owner', 'GET', '/rent/dues?page=1&search=resident%2001')).dues
    assert.deepEqual(listed.map((d) => d.security).sort(), [0, 3000])
    assert.equal(listed.find((d) => d.security).billingMonth, '2026-12')
    const months = await ok('owner', 'GET', '/rent/dues/months')
    assert.equal(months.security.reduce((t, s) => t + s.security, 0), now.dues.security)
    assert.deepEqual((await ok('owner', 'GET', '/rent/dues/months?upto=2026-11')).security, [])
    assert.deepEqual((await ok('manager', 'GET', '/rent/dues/months')).security, [])
    let desk = await ok('owner', 'GET', '/payments/collectable')
    assert.equal(desk.dues.filter((d) => d.tenantId === String(one._id)).reduce((t, d) => t + d.balance + d.security, 0), 4000)
    assert.deepEqual(desk.security, [])
    // This manager sees dues but not residents, so the security stays hidden.
    assert.equal((await home('manager')).dues.security, 0)

    // Collected in parts: the first part of a security that had not come at all, then someone who paid only rent.
    await ok('owner', 'POST', `/onboarding/${one._id}/deposit-payments`, { amount: 1000, method: 'CASH' })
    const deposit = await models.Deposit.findOne({ tenant: one._id })
    assert.deepEqual([deposit.amount, deposit.receipts.length], [1000, 1])
    await models.RentDue.updateOne({ tenant: two._id, billingMonth: '2026-12' }, { status: 'PAID', paidAmount: 1000 })
    assert.deepEqual((await card(two)).pending, { amount: 500, rent: 0, security: 500, overdue: false })
    desk = await ok('owner', 'GET', '/payments/collectable')
    assert.deepEqual(desk.security.map((s) => [s.name, s.security]), [['Resident 02', 500]], 'rent paid, security still to come')

    // Someone who left, or whose security is settled, owes none.
    await models.Tenant.updateOne({ _id: two._id }, { status: 'LEFT' })
    now = await home('owner')
    assert.deepEqual([(await card(two, '?status=LEFT')).pending.security, now.dues.security], [0, 2000])
    await models.Tenant.updateOne({ _id: two._id }, { status: 'ACTIVE' })
    await models.RentDue.updateOne({ tenant: two._id, billingMonth: '2026-12' }, { status: 'OVERDUE', paidAmount: 0 })
    await models.Deposit.deleteMany({ tenant: { $in: [one._id, two._id] } })
  })

  it('gives rent and payments a page at a time, every row once', async () => {
    for (const [path, key, total] of [['/rent/dues', 'dues', 130], ['/payments', 'payments', 65]]) {
      const seen = []
      let page = 1, answer
      do {
        answer = await ok('owner', 'GET', `${path}?page=${page++}&limit=50`)
        assert.equal(answer.total, total)
        assert.ok(answer[key].length <= 50)
        seen.push(...answer[key].map((r) => r._id))
      } while (answer.hasMore)
      assert.equal(new Set(seen).size, total, path)
      assert.equal(seen.length, total, path)
    }
    assert.equal((await call('owner', 'GET', '/payments?page=1&limit=5000')).status, 400)
  })

  it('searches everything by name, phone or room, not only the page', async () => {
    for (const words of ['resident 07', '9800000007', 'room 507']) {
      const { dues, total } = await ok('owner', 'GET', `/rent/dues?page=1&search=${encodeURIComponent(words)}`)
      assert.equal(total, 2, words)
      assert.deepEqual([...new Set(dues.map((d) => d.tenant.name))], ['Resident 07'])
      assert.equal(dues[0].place, 'Room 507 · Bed A')
      assert.equal((await ok('owner', 'GET', `/payments?page=1&search=${encodeURIComponent(words)}`)).total, 1, words)
    }
    assert.equal((await ok('owner', 'GET', '/rent/dues?page=1&search=(.*')).total, 0, 'signs are plain text')
  })

  it('filters by property, month, status and dues till a month', async () => {
    assert.equal((await ok('owner', 'GET', `/rent/dues?page=1&propertyId=${ids.b}`)).total, 10)
    assert.equal((await ok('owner', 'GET', '/rent/dues?page=1&month=2026-11')).total, 65)
    assert.equal((await ok('owner', 'GET', '/rent/dues?page=1&status=PAID&month=2026-12')).total, 0)
    assert.equal((await ok('owner', 'GET', '/rent/dues?page=1&upto=2026-12')).total, 65, 'only what is unpaid')
    // 30 November 23:30 in India.
    assert.equal((await ok('owner', 'GET', '/payments?page=1&month=2026-11')).total, 65)
    assert.equal((await ok('owner', 'GET', '/payments?page=1&month=2026-12')).total, 0)
  })

  it('adds up unpaid rent month by month', async () => {
    assert.deepEqual(await ok('owner', 'GET', '/rent/dues/months'), { months: ['2026-12', '2026-11'], owed: [{ billingMonth: '2026-12', amount: 65000, residents: 65 }], security: [] })
    assert.deepEqual((await ok('manager', 'GET', '/rent/dues/months')).owed, [{ billingMonth: '2026-12', amount: 60000, residents: 60 }])
    assert.deepEqual((await ok('owner', 'GET', '/rent/dues/months?upto=2026-11')).owed, [])
  })

  it('keeps managers to their properties, residents to their own, and businesses apart', async () => {
    assert.equal((await ok('manager', 'GET', '/rent/dues?page=1')).total, 120)
    assert.equal((await ok('manager', 'GET', '/payments?page=1')).total, 60)
    assert.equal((await ok('manager', 'GET', `/payments?page=1&propertyId=${ids.b}`)).total, 0)
    assert.equal((await ok('manager', 'GET', `/payments?tenantId=${ids.inB.tenant}`)).payments.length, 0)
    assert.equal((await call('manager', 'GET', `/rent/dues/${ids.inB.due}`)).status, 404)
    assert.equal((await ok('idle', 'GET', '/rent/dues?page=1')).total, 0)
    assert.equal((await ok('stranger', 'GET', '/rent/dues?page=1')).total, 0)
    assert.equal((await call('stranger', 'GET', `/rent/dues/${ids.inA.due}`)).status, 404)

    const mine = await ok('resident', 'GET', '/rent/dues')
    assert.equal(mine.dues.length, 2)
    assert.ok(mine.dues.every((d) => d.tenant._id === ids.inA.tenant))
    assert.equal((await ok('resident', 'GET', `/rent/dues?page=1&tenantId=${ids.inB.tenant}`)).total, 0)
    assert.equal((await ok('resident', 'GET', `/rent/dues?tenantId=${ids.inB.tenant}`)).dues.length, 0)
    assert.equal((await call('resident', 'GET', `/rent/dues/${ids.inB.due}`)).status, 404)
    assert.equal((await ok('resident', 'GET', `/rent/dues/${ids.inA.due}`)).due.place, 'Room 500 · Bed A')
    assert.equal((await call('resident', 'GET', '/payments?page=1')).status, 403)
  })

  it('writes down a failure with a code, without what was typed, for the owner only', async () => {
    const { Payment } = models
    const real = Payment.countDocuments
    Payment.countDocuments = () => { throw new Error('dup key { phone: "9812345678" } for a@b.com at mongodb+srv://u:secret@host/db') }
    const before = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    let result
    try { result = await call('owner', 'GET', '/payments?page=1&search=resident') } finally { Payment.countDocuments = real; process.env.NODE_ENV = before ?? '' }
    assert.equal(result.status, 500)
    assert.match(result.code, /^[A-Z2-9]{6}$/)
    assert.ok(result.message.includes(result.code) && !result.message.includes('dup key'))
    await new Promise((r) => setTimeout(r, 200))
    const [problem] = (await ok('owner', 'GET', '/change-log/problems')).problems
    assert.equal(problem.code, result.code)
    assert.equal(problem.path, '/api/payments')
    assert.doesNotMatch(problem.message, /9812345678|a@b\.com|secret/)
    assert.equal((await call('manager', 'GET', '/change-log/problems')).status, 403)
    assert.equal((await ok('stranger', 'GET', '/change-log/problems')).problems.length, 0)
  })

  it('does not sign anyone out when the database fails, but does for a bad token', async () => {
    const { User } = models
    const real = User.findById
    User.findById = () => { throw new Error('connection lost') }
    try { assert.equal((await call('owner', 'GET', '/payments?page=1')).status, 500) } finally { User.findById = real }
    who.bad = 'not-a-token'
    assert.equal((await call('bad', 'GET', '/payments?page=1')).status, 401)
  })

  it('answers the health check from the database', async () => {
    assert.equal((await call(null, 'GET', '/health')).status, 200)
  })

  it('deletes a resident’s account only when asked, after they left, and keeps the money records', async () => {
    const { Tenant, User, RentDue } = models
    const file = { storage: 'database', mimeType: 'image/jpeg' }
    await Tenant.updateOne({ _id: ids.inA.tenant }, { $set: { 'kyc.documents': [{ kind: 'PHOTO', ...file }], profilePicture: file, profilePictureAt: new Date() } })
    const { request } = await ok('resident', 'POST', '/me/deletion-request', { message: 'Please' })
    assert.equal((await call('resident', 'POST', '/me/deletion-request', {})).status, 409)
    assert.equal((await call('manager', 'GET', '/deletion-requests')).status, 403)
    assert.equal((await call('stranger', 'POST', `/deletion-requests/${request._id}/approve`, {})).status, 409)
    assert.equal((await call('owner', 'POST', `/deletion-requests/${request._id}/approve`, {})).status, 409, 'still lives here')

    await Tenant.updateOne({ _id: ids.inA.tenant }, { status: 'LEFT' })
    const done = await ok('owner', 'POST', `/deletion-requests/${request._id}/approve`, { deleteFiles: true })
    assert.equal(done.requests[0].status, 'DONE')
    assert.equal((await call('owner', 'POST', `/deletion-requests/${request._id}/approve`, {})).status, 409)
    assert.equal((await call('resident', 'GET', '/me/tenancy')).status, 401, 'signed out')
    const [tenant, user] = await Promise.all([Tenant.findById(ids.inA.tenant).select('+profilePicture').lean(), User.findById(ids.resident).select('+passwordHash').lean()])
    assert.equal(tenant.user, undefined)
    assert.equal(tenant.kyc.documents.length, 0)
    assert.equal(tenant.profilePicture, undefined)
    assert.equal(user.status, 'DEACTIVATED')
    assert.doesNotMatch(user.phone, /^9/)
    assert.equal(await RentDue.countDocuments({ tenant: ids.inA.tenant }), 2)
  })

  it('declines a deletion with a reason and lets a resident take one back', async () => {
    const { Tenant, User } = models
    const { generateAccessToken } = await import('../src/utils/token.js')
    const user = await User.create({ name: 'Resident 64', role: 'TENANT', phone: '9000000199', status: 'ACTIVE', organization: (await Tenant.findById(ids.inB.tenant)).organization })
    await Tenant.updateOne({ _id: ids.inB.tenant }, { user: user._id })
    who.second = generateAccessToken(user)
    const first = (await ok('second', 'POST', '/me/deletion-request', {})).request
    assert.equal((await ok('second', 'POST', `/me/deletion-request/${first._id}/withdraw`, {})).request.status, 'WITHDRAWN')
    const again = (await ok('second', 'POST', '/me/deletion-request', {})).request
    assert.equal((await call('owner', 'POST', `/deletion-requests/${again._id}/decline`, { reason: '' })).status, 400)
    await ok('owner', 'POST', `/deletion-requests/${again._id}/decline`, { reason: 'Rent is still due.' })
    assert.equal((await ok('second', 'GET', '/me/deletion-request')).request.reason, 'Rent is still due.')
  })
})
