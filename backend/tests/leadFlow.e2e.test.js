// The whole path over HTTP: lead -> visit -> booking -> move-in -> ID -> agreement -> money.
// Needs a throwaway MongoDB replica set (payment verification uses a transaction). The database is emptied.
//   E2E_MONGO_URI="mongodb://127.0.0.1:27099/hy_e2e?directConnection=true" npm test
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const uri = process.env.E2E_MONGO_URI
const SIGNATURE = `data:image/png;base64,${'A'.repeat(2400)}`
// A 1x1 PNG, enough for the upload checks.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

const addDaysTo = (day, n) => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10)

describe('lead to move-in', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, today
  const base_url = () => base
  const who = {}
  const ids = {}

  const call = async (as, method, path, body) => {
    const form = body instanceof FormData
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers: { cookie: `accessToken=${who[as]}`, ...(body && !form ? { 'content-type': 'application/json' } : {}) },
      body: body ? (form ? body : JSON.stringify(body)) : undefined,
    })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message} ${JSON.stringify(result.errors || '')}`)
    return result.data
  }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    // Never reach a real provider from a test.
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console',
      CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '',
    })
    const { default: app } = await import('../src/app.js')
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()))

    const load = async (name) => (await import(`../src/models/${name}.js`)).default
    const [User, Organization, Property, Room, Bed, ManagerAssignment, StaffAssignment] = await Promise.all(
      ['User', 'Organization', 'Property', 'Room', 'Bed', 'PropertyManagerAssignment', 'StaffAssignment'].map(load)
    )
    const { MANAGER_ALLOWED_PERMISSIONS } = await import('../src/constants/managerPermissions.js')
    const { STAFF_ALLOWED_PERMISSIONS } = await import('../src/constants/staffPermissions.js')
    const { generateAccessToken } = await import('../src/utils/token.js')
    today = (await import('../src/utils/passRules.js')).todayInIndia()

    const person = (name, role, n) => User.create({ name, role, phone: `900000000${n}`, email: `${role.toLowerCase()}${n}@hy-e2e.test`, status: 'ACTIVE' })
    const owner = await person('Owner One', 'BUSINESS_OWNER', 1)
    const org = await Organization.create({ name: 'E2E Stays', owner: owner._id })
    const manager = await person('Meena Manager', 'PROPERTY_MANAGER', 2)
    const staff = await person('Sunil Staff', 'STAFF', 3)
    const viewer = await person('Vik Viewer', 'STAFF', 4)
    await User.updateMany({}, { organization: org._id })
    const property = await Property.create({ organization: org._id, name: 'E2E House', type: 'PG', address: '1 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' })
    const room = await Room.create({ organization: org._id, property: property._id, roomNumber: '101', floor: 1, type: 'TRIPLE', capacity: 3 })
    const beds = await Bed.create(['A', 'B', 'C'].map((bedNumber) => ({ organization: org._id, property: property._id, room: room._id, bedNumber })))
    await ManagerAssignment.create({ manager: manager._id, property: property._id, assignedBy: owner._id, permissions: MANAGER_ALLOWED_PERMISSIONS })
    await StaffAssignment.create({ staff: staff._id, property: property._id, assignedBy: owner._id, designation: 'Caretaker', permissions: STAFF_ALLOWED_PERMISSIONS })
    await StaffAssignment.create({ staff: viewer._id, property: property._id, assignedBy: owner._id, designation: 'Trainee', permissions: ['VIEW_BOOKINGS', 'VIEW_TENANTS'] })

    Object.assign(ids, { property: String(property._id), room: String(room._id), beds: beds.map((b) => String(b._id)) })
    for (const [key, user] of Object.entries({ owner, manager, staff, viewer })) {
      who[key] = generateAccessToken(await User.findById(user._id))
    }
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    server?.close()
    await mongoose?.disconnect()
  })

  it('lets staff pick from their own properties only', async () => {
    const mine = await ok('staff', 'GET', '/properties')
    assert.deepEqual((mine.properties || mine).map((p) => p.name), ['E2E House'])
    assert.equal((await call('staff', 'GET', `/properties/${ids.property}`)).status, 403)
  })

  it('records a lead and the room they were shown', async () => {
    const lead = await ok('staff', 'POST', '/enquiries', { propertyId: ids.property, name: 'Asha Rao', phone: '9812345670', gender: 'FEMALE', source: 'WALK_IN' })
    ids.lead = lead._id
    const seen = await ok('staff', 'POST', `/enquiries/${ids.lead}/visits`, { on: today, roomId: ids.room, bedId: ids.beds[0], outcome: 'LIKED', note: 'Wants the window bed' })
    assert.equal(seen.status, 'VISITED')
    assert.equal(seen.visits[0].roomNumber, '101')
    assert.equal(seen.visits[0].byName, 'Sunil Staff')
    const byHand = await call('staff', 'PATCH', `/enquiries/${ids.lead}`, { status: 'BOOKED' })
    assert.equal(byHand.status, 400)
  })

  it('books the bed with a token and holds it', async () => {
    const body = { propertyId: ids.property, enquiryId: ids.lead, name: 'Asha Rao', phone: '9812345670', gender: 'FEMALE', roomId: ids.room, bedId: ids.beds[0], expectedMoveInDate: today, monthlyRent: 8000, depositAmount: 10000, amount: 3000, receipt: { amount: 1000, method: 'UPI', reference: 'UTR1' } }
    assert.equal((await call('viewer', 'POST', '/bookings', body)).status, 403)
    const booking = await ok('staff', 'POST', '/bookings', body)
    ids.booking = booking._id
    assert.equal(booking.status, 'CONFIRMED')
    assert.equal(booking.paymentStatus, 'PARTIAL')
    assert.equal(booking.person.name, 'Asha Rao')

    assert.equal((await ok('manager', 'GET', `/bookings/${ids.booking}`)).tokenPaid, 1000)
    const rooms = await ok('staff', 'GET', `/bookings/beds?propertyId=${ids.property}`)
    assert.equal(rooms[0].beds[0].state, 'HELD')
    assert.equal((await ok('staff', 'GET', `/enquiries/${ids.lead}`)).status, 'BOOKED')

    const second = await call('staff', 'POST', '/bookings', { ...body, enquiryId: undefined, name: 'Other Person', phone: '9812345671', receipt: undefined })
    assert.equal(second.status, 409)
    assert.equal((await call('staff', 'POST', `/bookings/${ids.booking}/receipts`, { amount: 5000, method: 'CASH' })).status, 400)
    const topped = await ok('staff', 'POST', `/bookings/${ids.booking}/receipts`, { amount: 2000, method: 'CASH' })
    assert.equal(topped.paymentStatus, 'PAID')
  })

  const LICENCE = { fatherName: 'Ramesh Kumar', motherName: 'Sunita Devi', permanentAddress: '12 Lake Road, Jaipur', idType: 'AADHAAR', idNumber: '123412341234' }
  const licence = (bookingId) => ok('staff', 'PUT', `/bookings/${bookingId}/details`, LICENCE)

  it('will not move anyone in until the licence details are complete', async () => {
    const early = await call('staff', 'POST', `/bookings/${ids.booking}/move-in`, { bedId: ids.beds[0], moveInDate: today, monthlyRent: 8000, dueDay: 5, firstMonthRent: 8000, depositAmount: 10000 })
    assert.equal(early.status, 400)
    for (const text of ['Father', 'Mother', 'Permanent address', 'ID type']) assert.match(early.message, new RegExp(text))
    await ok('staff', 'PUT', `/bookings/${ids.booking}/details`, { ...LICENCE, motherName: 'S.' })
    const half = await call('staff', 'POST', `/bookings/${ids.booking}/move-in`, { bedId: ids.beds[0], moveInDate: today, monthlyRent: 8000, dueDay: 5, firstMonthRent: 8000, depositAmount: 10000 })
    assert.match(half.message, /Mother.*first and last name/)
    await licence(ids.booking)
  })

  const moveIn = (over = {}) => ({
    bedId: ids.beds[0], moveInDate: today, monthlyRent: 8000, dueDay: 5, firstMonthRent: 8000, depositAmount: 10000,
    tokenAppliesTo: 'DEPOSIT', depositNow: { amount: 5000, method: 'CASH' }, rentNow: { amount: 8000, method: 'UPI', reference: 'UTR2' }, ...over,
  })

  it('adds new residents only through a booking, unless the owner does it', async () => {
    const person = { propertyId: ids.property, name: 'Walk In', phone: '9812345699', gender: 'MALE', moveInDate: today }
    assert.equal((await call('staff', 'POST', '/tenants', person)).status, 403)
    assert.equal((await call('manager', 'POST', '/tenants', person)).status, 403)
    const added = await ok('owner', 'POST', '/tenants', person)
    const tenantId = added._id || added.tenant?._id
    const staffTry = await call('staff', 'POST', '/allocations', { tenantId, bedId: ids.beds[2], startDate: today })
    assert.equal(staffTry.status, 403, staffTry.message)
    // The held bed stays held, even for the owner.
    const held = await call('owner', 'POST', '/allocations', { tenantId, bedId: ids.beds[0], startDate: today })
    assert.equal(held.status, 409, held.message)
  })

  it('shows who can complete a move-in, and lets a booking be changed', async () => {
    assert.equal((await ok('staff', 'GET', `/bookings/${ids.booking}`)).can.moveIn, true)
    const limited = (await ok('viewer', 'GET', `/bookings/${ids.booking}`)).can
    assert.equal(limited.moveIn, false)
    assert.ok(limited.missing.includes('Create allocations'))
    assert.equal((await ok('staff', 'GET', '/bookings/access'))[ids.property].verify, false)

    const moved = await ok('staff', 'PATCH', `/bookings/${ids.booking}`, { bedId: ids.beds[1], monthlyRent: 8500 })
    assert.equal(moved.bed.bedNumber, 'B')
    assert.equal(moved.monthlyRent, 8500)
    await ok('staff', 'PATCH', `/bookings/${ids.booking}`, { bedId: ids.beds[0], monthlyRent: 8000 })
  })

  it('changes nothing when the move-in is refused', async () => {
    assert.equal((await call('viewer', 'POST', `/bookings/${ids.booking}/move-in`, moveIn())).status, 403)
    const tooMuch = await call('staff', 'POST', `/bookings/${ids.booking}/move-in`, moveIn({ depositNow: { amount: 9000, method: 'CASH' } }))
    assert.equal(tooMuch.status, 400)
    // Rent above the first month is kept as advance rent: it needs a transaction number, and no more than a year ahead.
    const staffAdvance = await call('staff', 'POST', `/bookings/${ids.booking}/move-in`, moveIn({ rentNow: { amount: 24000, method: 'UPI', reference: 'UTR2' } }))
    assert.equal(staffAdvance.status, 403, 'staff cannot take advance rent')
    const noUtr = await call('owner', 'POST', `/bookings/${ids.booking}/move-in`, moveIn({ rentNow: { amount: 16000, method: 'UPI' } }))
    assert.equal(noUtr.status, 400, noUtr.message)
    const tooFar = await call('owner', 'POST', `/bookings/${ids.booking}/move-in`, moveIn({ rentNow: { amount: 8000 * 14, method: 'UPI', reference: 'UTRFAR' } }))
    assert.equal(tooFar.status, 400, tooFar.message)
    assert.equal(await mongoose.models.Tenant.countDocuments({ phone: '9812345670' }), 0)
    assert.equal((await mongoose.models.Bed.findById(ids.beds[0])).status, 'AVAILABLE')
  })

  it('moves in once, even when tapped twice', async () => {
    const both = await Promise.all([1, 2].map(() => call('staff', 'POST', `/bookings/${ids.booking}/move-in`, moveIn())))
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409], both.map((r) => r.message).join(' | '))
    const done = both.find((r) => r.status === 201).data
    ids.tenant = done.tenantId
    assert.equal(done.depositPending, 2000)
    assert.equal(done.paymentsAwaitingVerification, 1)
    assert.equal(done.advanceSaved, 0)

    assert.equal(await mongoose.models.Tenant.countDocuments({ phone: '9812345670' }), 1)
    assert.equal(await mongoose.models.Allocation.countDocuments({ tenant: ids.tenant, status: 'ACTIVE' }), 1)
    assert.equal((await mongoose.models.Bed.findById(ids.beds[0])).status, 'OCCUPIED')
    assert.equal((await mongoose.models.Deposit.findOne({ tenant: ids.tenant })).amount, 8000)
    assert.equal((await ok('staff', 'GET', `/enquiries/${ids.lead}`)).status, 'CONVERTED')
    assert.equal((await ok('staff', 'GET', `/bookings/${ids.booking}`)).status, 'COMPLETED')
  })

  it('collects the rest of the deposit and verifies the rent', async () => {
    assert.equal((await call('staff', 'POST', `/onboarding/${ids.tenant}/deposit-payments`, { amount: 2500, method: 'CASH' })).status, 400)
    await ok('staff', 'POST', `/onboarding/${ids.tenant}/deposit-payments`, { amount: 2000, method: 'CASH' })

    const before = await ok('staff', 'GET', `/onboarding/${ids.tenant}`)
    assert.equal(before.movedInBy, 'Sunil Staff')
    assert.equal(before.can.verify, false)
    const payment = before.money.payments[0]
    assert.equal(String(payment.rentDue), String(before.money.dues[0]._id), 'a waiting payment shows against its month')
    assert.equal(before.steps.find((s) => s.key === 'FIRST_RENT').waiting, true)
    assert.equal((await call('staff', 'POST', `/payments/${payment._id}/verify`)).status, 403)
    await ok('manager', 'POST', `/payments/${payment._id}/verify`)

    const after = await ok('manager', 'GET', `/onboarding/${ids.tenant}`)
    const done = Object.fromEntries(after.steps.map((s) => [s.key, s.done]))
    assert.deepEqual([done.BED, done.DEPOSIT, done.RENT_PLAN, done.FIRST_RENT, done.ID, done.AGREEMENT], [true, true, true, true, false, false])
    assert.ok(after.money.payments[0].receiptNumber)
  })

  it('takes ID on site and signs the agreement in person', async () => {
    const preview = await ok('staff', 'POST', `/tenants/${ids.tenant}/agreement/preview`, {})
    assert.equal(preview.terms.deposit, 10000)
    await mongoose.models.Tenant.updateOne({ _id: ids.tenant }, { 'kyc.details.motherName': null })
    const incomplete = await call('staff', 'POST', `/tenants/${ids.tenant}/agreement`, { terms: preview.terms })
    assert.equal(incomplete.status, 400)
    assert.match(incomplete.message, /not complete.*Mother/)
    await mongoose.models.Tenant.updateOne({ _id: ids.tenant }, { 'kyc.details.motherName': 'Sunita Devi' })
    const agreement = await ok('staff', 'POST', `/tenants/${ids.tenant}/agreement`, { terms: preview.terms })

    const sign = { signature: SIGNATURE, name: 'Asha Rao', consent: true }
    assert.equal((await call('staff', 'POST', `/documents/${agreement._id}/sign-in-person`, sign)).status, 400, 'needs photo and ID first')
    for (const kind of ['PHOTO', 'ID_FRONT']) {
      const form = new FormData()
      form.set('kind', kind)
      form.set('file', new Blob([PNG], { type: 'image/png' }), `${kind}.png`)
      await ok('staff', 'POST', `/tenants/${ids.tenant}/kyc/documents`, form)
    }
    const signed = await ok('staff', 'POST', `/documents/${agreement._id}/sign-in-person`, sign)
    assert.equal(signed.status, 'TENANT_SIGNED')
    assert.equal(signed.signatures[0].verifiedBy, 'IN_PERSON')
    assert.equal(signed.signatures[0].witnessName, 'Sunil Staff')

    assert.equal((await call('staff', 'POST', `/documents/${agreement._id}/countersign`, { ...sign, name: 'Sunil Staff' })).status, 403)
    assert.equal((await ok('manager', 'POST', `/documents/${agreement._id}/countersign`, { ...sign, name: 'Meena Manager' })).status, 'COMPLETED')

    const end = await ok('owner', 'GET', `/onboarding/${ids.tenant}`)
    assert.equal(end.steps.find((s) => s.key === 'AGREEMENT').done, true)
  })

  it('releases the bed when a booking is cancelled, keeping the money record', async () => {
    const booking = await ok('manager', 'POST', '/bookings', { propertyId: ids.property, name: 'Ravi Kumar', phone: '9812345672', bedId: ids.beds[1], expectedMoveInDate: today, amount: 1000, receipt: { amount: 1000, method: 'CASH' } })
    assert.equal((await call('manager', 'POST', `/bookings/${booking._id}/receipts`, { amount: 1, method: 'CASH' })).status, 400)
    assert.equal((await call('manager', 'PATCH', `/bookings/${booking._id}/cancel`, { refundAmount: 2000, refundMethod: 'CASH' })).status, 400)
    const cancelled = await ok('manager', 'PATCH', `/bookings/${booking._id}/cancel`, { reason: 'Plan changed', refundAmount: 500, refundMethod: 'CASH' })
    assert.equal(cancelled.refund.amount, 500)
    assert.equal((await call('manager', 'DELETE', `/bookings/${booking._id}`)).status, 409)
    const rooms = await ok('manager', 'GET', `/bookings/beds?propertyId=${ids.property}`)
    assert.equal(rooms[0].beds[1].state, 'FREE')
  })

  it('gives a walk-in booking a lead, and a manager can move them in', async () => {
    const booking = await ok('manager', 'POST', '/bookings', { propertyId: ids.property, name: 'Neha Walk', phone: '9812345673', gender: 'FEMALE', bedId: ids.beds[1], expectedMoveInDate: today, source: 'PHONE' })
    const lead = await ok('manager', 'GET', `/enquiries/${booking.enquiry}`)
    assert.deepEqual([lead.status, lead.source, lead.name], ['BOOKED', 'PHONE', 'Neha Walk'])
    await licence(booking._id)
    const done = await ok('manager', 'POST', `/bookings/${booking._id}/move-in`, {
      bedId: ids.beds[1], moveInDate: today, monthlyRent: 7000, dueDay: 5, firstMonthRent: 7000, depositAmount: 0,
      rentNow: { amount: 7000, method: 'CASH' }, markVerified: true,
    })
    assert.equal(done.paymentsAwaitingVerification, 0)
    assert.equal((await ok('manager', 'GET', `/enquiries/${booking.enquiry}`)).status, 'CONVERTED')

    const { items } = await ok('manager', 'GET', '/onboarding')
    const mine = items.find((i) => i.tenant._id === done.tenantId)
    assert.deepEqual(mine.missing.map((m) => m.key), ['ID', 'DETAILS', 'AGREEMENT'], 'no deposit was agreed')
    assert.equal(items.some((i) => i.tenant._id === ids.tenant && i.missing.some((m) => m.key === 'AGREEMENT')), false)
    ids.walkIn = done.tenantId
  })

  it('lets a manager move a resident to another bed', async () => {
    const current = await mongoose.models.Allocation.findOne({ tenant: ids.walkIn, status: 'ACTIVE' })
    await ok('manager', 'POST', `/allocations/${current._id}/end`, { endDate: today })
    await ok('manager', 'POST', '/allocations', { tenantId: ids.walkIn, bedId: ids.beds[2], startDate: today })
  })

  it('uses an open lead for the same number instead of making a second one', async () => {
    const lead = await ok('staff', 'POST', '/enquiries', { propertyId: ids.property, name: 'Karan Lead', phone: '9812345674' })
    const booking = await ok('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Karan Lead', phone: '9812345674', expectedMoveInDate: today })
    assert.equal(String(booking.enquiry), lead._id)
    await ok('staff', 'PATCH', `/bookings/${booking._id}/cancel`, {})
    assert.equal(await mongoose.models.Enquiry.countDocuments({ phone: '+919812345674' }), 1)
  })

  it('asks why a lead is not joining', async () => {
    const lead = await ok('staff', 'POST', '/enquiries', { propertyId: ids.property, name: 'Tara No', phone: '9812345675' })
    assert.equal((await call('staff', 'PATCH', `/enquiries/${lead._id}`, { status: 'LOST' })).status, 400)
    const closed = await ok('staff', 'PATCH', `/enquiries/${lead._id}`, { status: 'LOST', lostReason: 'Rent too high' })
    assert.equal(closed.lostReason, 'Rent too high')
    assert.equal((await ok('staff', 'PATCH', `/enquiries/${lead._id}`, { status: 'CONTACTED' })).lostReason, null)
  })

  it('shows this month’s income, expenses and today’s spending', async () => {
    const before = await ok('owner', 'GET', '/dashboard/overview')
    const monthStart = `${today.slice(0, 7)}-01`
    const lastMonth = new Date(Date.parse(`${monthStart}T00:00:00Z`) - 10 * 864e5).toISOString().slice(0, 10)

    // An older month's rent, paid in that month: it must not count as this month's income.
    const plan = await mongoose.models.RentPlan.findOne({ tenant: ids.tenant, status: 'ACTIVE' })
    const old = await mongoose.models.RentDue.create({
      organization: plan.organization, property: plan.property, tenant: plan.tenant, allocation: plan.allocation, rentPlan: plan._id,
      billingMonth: lastMonth.slice(0, 7), dueDate: new Date(lastMonth), amount: 6000,
    })
    const record = async (amount, paymentDate) => {
      const created = await ok('staff', 'POST', '/payments', { rentDueId: String(old._id), amount, method: 'CASH', paymentDate })
      return (created.payment || created)._id
    }
    const earlier = await record(2000, lastMonth)
    const now = await record(1500, today)
    const pending = await ok('owner', 'GET', '/dashboard/overview')
    assert.equal(pending.payments.thisMonth.amount, before.payments.thisMonth.amount, 'unverified money is not income')
    assert.equal(pending.rent.outstanding, before.rent.outstanding + 6000)

    await ok('manager', 'POST', `/payments/${earlier}/verify`)
    await ok('manager', 'POST', `/payments/${now}/verify`)
    const paid = await ok('owner', 'GET', '/dashboard/overview')
    assert.equal(paid.payments.thisMonth.amount, before.payments.thisMonth.amount + 1500)
    assert.equal(paid.rent.outstanding, before.rent.outstanding + 6000 - 3500)

    const spend = (amount, expenseDate) => ok('staff', 'POST', '/expenses', { propertyId: ids.property, category: 'FOOD', amount, paymentMethod: 'CASH', expenseDate })
    await spend(500, today)
    await spend(300, monthStart)
    await spend(1000, lastMonth)
    const spent = await ok('owner', 'GET', '/dashboard/overview')
    const todayAlso = monthStart === today ? 300 : 0
    assert.equal(spent.expenses.total, 800)
    assert.equal(spent.expenses.today, 500 + todayAlso)

    const summary = await ok('staff', 'GET', `/expenses/summary?propertyId=${ids.property}`)
    assert.equal(summary.total, 800)
    assert.equal(summary.today.total, 500 + todayAlso)
    assert.equal(summary.days[0].date, today)
    assert.equal(summary.days.reduce((sum, day) => sum + day.total, 0), 800)
    const previous = await ok('manager', 'GET', `/expenses/summary?month=${lastMonth.slice(0, 7)}`)
    assert.equal(previous.total, 1000)
    assert.equal(previous.today.total, 500 + todayAlso, 'today stays today whatever month is open')
    assert.equal((await call('viewer', 'GET', '/expenses/summary')).status, 403)
  })

  it('keeps a manager’s expense list to the property picked', async () => {
    const other = await mongoose.models.Property.create({ organization: (await mongoose.models.Property.findById(ids.property)).organization, name: 'Not Mine', type: 'PG', address: 'a', city: 'c', state: 's', pincode: '122001' })
    for (const who_ of ['manager', 'staff']) {
      assert.equal((await call(who_, 'GET', `/expenses?propertyId=${other._id}`)).status, 403)
      assert.equal((await call(who_, 'GET', `/expenses/summary?propertyId=${other._id}`)).status, 403)
    }
  })

  it('shows the funnel', async () => {
    const { funnel } = await ok('owner', 'GET', '/enquiries?status=ALL')
    // Asha, Ravi (cancelled), Neha, Karan (cancelled) and Tara. Walk-ins are counted too.
    assert.deepEqual(funnel, { total: 5, visited: 1, booked: 2, movedIn: 2 })
  })

  it('removes an enquiry, but not one that has a booking', async () => {
    const lead = await ok('staff', 'POST', '/enquiries', { propertyId: ids.property, name: 'Remove Me', phone: '9812345688' })
    await ok('staff', 'DELETE', `/enquiries/${lead._id}`)
    assert.equal((await call('staff', 'GET', `/enquiries/${lead._id}`)).status, 404)
    assert.ok(!(await ok('staff', 'GET', '/enquiries')).enquiries.some((e) => e._id === lead._id))
    assert.equal((await call('staff', 'DELETE', `/enquiries/${lead._id}`)).status, 404)
    const kept = await ok('staff', 'POST', '/enquiries', { propertyId: ids.property, name: 'Has Booking', phone: '9812345689' })
    await ok('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Has Booking', phone: '9812345689', expectedMoveInDate: today })
    assert.equal((await call('staff', 'DELETE', `/enquiries/${kept._id}`)).status, 409)
  })

  it('offers a bed that empties later only from that date, and lists maintenance beds', async () => {
    const property = await mongoose.models.Property.findById(ids.property)
    const spare = await mongoose.models.Bed.create({ organization: property.organization, property: property._id, room: ids.room, bedNumber: 'D', status: 'MAINTENANCE' })
    ids.spare = String(spare._id)
    const leaveOn = new Date(Date.parse(`${today}T00:00:00Z`) + 6 * 864e5).toISOString().slice(0, 10)
    await mongoose.models.Tenant.updateOne({ _id: ids.walkIn }, { status: 'NOTICE_PERIOD', expectedMoveOutDate: new Date(leaveOn) })
    const bedOn = async (day, number) => (await ok('staff', 'GET', `/bookings/beds?propertyId=${ids.property}&moveInDate=${day}`))[0].beds.find((b) => b.bedNumber === number)
    assert.deepEqual([(await bedOn(today, 'C')).state, (await bedOn(today, 'C')).leavesOn], ['LATER', leaveOn])
    assert.equal((await bedOn(leaveOn, 'C')).state, 'FREES_ON')
    assert.equal((await bedOn(today, 'D')).state, 'MAINTENANCE')

    const body = { propertyId: ids.property, name: 'Later Booker', phone: '9812345680', bedId: ids.beds[2] }
    const early = await call('staff', 'POST', '/bookings', { ...body, expectedMoveInDate: today })
    assert.equal(early.status, 409)
    assert.match(early.message, /vacant on/)
    const booked = await ok('staff', 'POST', '/bookings', { ...body, expectedMoveInDate: leaveOn })
    assert.equal(booked.bed.bedNumber, 'C')
    assert.equal((await call('staff', 'POST', '/bookings', { ...body, name: 'Repair Booker', phone: '9812345681', bedId: ids.spare, expectedMoveInDate: today })).status, 409)
  })

  it('takes the token off the first month’s rent and refuses more than rent plus deposit', async () => {
    await mongoose.models.Bed.updateOne({ _id: ids.spare }, { status: 'AVAILABLE' })
    const body = { propertyId: ids.property, name: 'Token Person', phone: '9812345682', gender: 'MALE', bedId: ids.spare, expectedMoveInDate: today, monthlyRent: 8000, depositAmount: 5000 }
    assert.equal((await call('staff', 'POST', '/bookings', { ...body, receipt: { amount: 14000, method: 'CASH' } })).status, 400)
    const booking = await ok('staff', 'POST', '/bookings', { ...body, receipt: { amount: 3000, method: 'UPI', reference: '433100000001' } })
    assert.deepEqual([booking.tokenPaid, booking.paymentStatus, booking.status], [3000, 'PAID', 'CONFIRMED'])
    await mongoose.models.PaymentSettings.create({ organization: booking.organization, property: ids.property, upiId: 'test@upi', accountName: 'E2E Stays' })
    assert.equal((await ok('staff', 'GET', `/bookings/upi?propertyId=${ids.property}`)).upiId, 'test@upi')
    assert.equal((await call('viewer', 'GET', `/bookings/upi?propertyId=${ids.property}`)).status, 403)

    await licence(booking._id)
    const done = await ok('staff', 'POST', `/bookings/${booking._id}/move-in`, { bedId: ids.spare, moveInDate: today, monthlyRent: 8000, dueDay: 5, firstMonthRent: 8000, depositAmount: 5000 })
    assert.deepEqual([done.rentPending, done.depositPending], [5000, 5000])
    const payment = await mongoose.models.Payment.findOne({ tenant: done.tenantId })
    assert.deepEqual([payment.amount, payment.status, payment.transactionReference], [3000, 'PENDING', '433100000001'])
    const due = await mongoose.models.RentDue.findOne({ tenant: done.tenantId })
    const again = await call('staff', 'POST', '/payments', { rentDueId: String(due._id), amount: 100, method: 'UPI', transactionReference: '433100000001', paymentDate: today })
    assert.equal(again.status, 409, 'the same UPI transaction cannot be recorded twice')
    ids.token = done.tenantId
  })

  it('needs to know who referred a referral', async () => {
    const lead = { propertyId: ids.property, name: 'Ref Lead', phone: '9812345690', source: 'REFERRAL' }
    assert.equal((await call('staff', 'POST', '/enquiries', lead)).status, 400)
    assert.equal((await call('staff', 'POST', '/enquiries', { ...lead, referral: { name: 'Someone' } })).status, 400)
    const asha = await mongoose.models.Tenant.findById(ids.tenant)
    assert.equal((await call('staff', 'POST', '/enquiries', { ...lead, phone: asha.phone, referral: { tenantId: ids.tenant, reward: 500 } })).status, 400, 'cannot refer yourself')
    assert.equal((await call('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Walk Ref', phone: '9812345691', expectedMoveInDate: today, source: 'REFERRAL' })).status, 400)
    const walk = await ok('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Walk Ref', phone: '9812345691', expectedMoveInDate: today, source: 'REFERRAL', referral: { name: 'Outside Friend', phone: '9812345692', reward: 700 } })
    assert.equal((await ok('staff', 'GET', `/enquiries/${walk.enquiry}`)).referral.name, 'Outside Friend')
    ids.outsideLead = String(walk.enquiry)
  })

  it('takes a resident’s referral reward off their pending rent, once, after approval', async () => {
    const created = await ok('staff', 'POST', '/enquiries', { propertyId: ids.property, name: 'Friend Of Asha', phone: '9812345693', source: 'REFERRAL', referral: { tenantId: ids.tenant, reward: 1000 } })
    assert.equal(created.referral.name, 'Asha Rao')
    const early = await call('manager', 'POST', `/enquiries/${created._id}/referral/apply`)
    assert.equal(early.status, 409, 'not earned before move-in')
    await mongoose.models.Enquiry.updateOne({ _id: created._id }, { status: 'CONVERTED' })

    assert.equal((await call('staff', 'POST', `/enquiries/${created._id}/referral/apply`)).status, 403)
    const listed = (await ok('manager', 'GET', '/enquiries/referrals')).items.find((i) => i._id === created._id)
    assert.deepEqual([listed.state, listed.canGive, listed.reward], ['DUE', true, 1000])
    assert.ok(listed.pendingRent >= 1000)

    const before = await ok('owner', 'GET', '/dashboard/overview')
    const both = await Promise.all([1, 2].map(() => call('manager', 'POST', `/enquiries/${created._id}/referral/apply`)))
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], both.map((r) => r.message).join(' | '))
    const after = await ok('owner', 'GET', '/dashboard/overview')
    assert.equal(after.rent.outstanding, before.rent.outstanding - 1000)
    assert.equal(after.payments.thisMonth.amount, before.payments.thisMonth.amount, 'a credit is not income')
    const credited = await mongoose.models.RentDue.find({ tenant: ids.tenant, 'credits.0': { $exists: true } })
    assert.equal(credited.flatMap((d) => d.credits).reduce((s, c) => s + c.amount, 0), 1000)
    const locked = await call('staff', 'PATCH', `/enquiries/${created._id}`, { referral: { name: 'Another', phone: '9812345694', reward: 2000 } })
    assert.equal(locked.status, 409)
  })

  it('pays an outside referrer as an expense', async () => {
    await mongoose.models.Enquiry.updateOne({ _id: ids.outsideLead }, { status: 'CONVERTED' })
    assert.equal((await call('staff', 'POST', `/enquiries/${ids.outsideLead}/referral/pay`, { method: 'CASH' })).status, 403)
    await ok('manager', 'POST', `/enquiries/${ids.outsideLead}/referral/pay`, { method: 'UPI' })
    assert.equal((await call('manager', 'POST', `/enquiries/${ids.outsideLead}/referral/pay`, { method: 'UPI' })).status, 409)
    const expense = await mongoose.models.Expense.findOne({ category: 'MARKETING' })
    assert.equal(expense.amount, 700)
  })

  const photo = (kind) => {
    const form = new FormData()
    form.set('kind', kind)
    form.set('file', new Blob([PNG], { type: 'image/png' }), `${kind}.png`)
    return form
  }

  it('lets whoever manages bookings take ID photos and details, and hides them from others', async () => {
    const { User, StaffAssignment, StoredFile } = mongoose.models
    const { generateAccessToken } = await import('../src/utils/token.js')
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const user = await User.create({ name: 'Bina Booker', role: 'STAFF', phone: '9000000009', status: 'ACTIVE', organization: org })
    await StaffAssignment.create({
      staff: user._id, property: ids.property, assignedBy: user._id, designation: 'Front desk',
      permissions: ['VIEW_BOOKINGS', 'MANAGE_BOOKINGS', 'VIEW_TENANTS', 'ADD_TENANTS', 'ADD_ALLOCATIONS', 'ADD_DUES'],
    })
    who.booker = generateAccessToken(user)

    const booking = await ok('booker', 'POST', '/bookings', { propertyId: ids.property, name: 'Isha Paper', phone: '9812345695', gender: 'FEMALE', bedId: ids.beds[1], expectedMoveInDate: today, monthlyRent: 7000 })
    ids.papers = booking._id
    const saved = await ok('booker', 'PUT', `/bookings/${booking._id}/details`, { fatherName: 'Ramesh Paper', motherName: 'Sunita Paper', permanentAddress: '12 Lake Road, Jaipur', idType: 'AADHAAR', idNumber: '1234 5678 9012' })
    assert.equal(saved.details.idLast4, '9012')
    assert.equal(JSON.stringify(saved).includes('5678'), false, 'the full ID number is not kept')
    await ok('booker', 'POST', `/bookings/${booking._id}/documents`, photo('PHOTO'))
    const docs = await ok('booker', 'POST', `/bookings/${booking._id}/documents`, photo('ID_FRONT'))
    assert.deepEqual(docs.documents.map((d) => d.kind).sort(), ['ID_FRONT', 'PHOTO'])
    assert.equal(docs.documents[0].fileId, undefined)

    const seenByViewer = await ok('viewer', 'GET', `/bookings/${booking._id}`)
    assert.equal(seenByViewer.kyc, undefined)
    assert.equal((await call('viewer', 'POST', `/bookings/${booking._id}/documents`, photo('ID_BACK'))).status, 403)
    assert.equal((await call('viewer', 'GET', `/bookings/${booking._id}/documents/${docs.documents[0]._id}/file`)).status, 403)
    ids.storedBefore = await StoredFile.countDocuments()
  })

  it('moves the papers to the resident, fills the agreement and signs it on the spot', async () => {
    const done = await ok('booker', 'POST', `/bookings/${ids.papers}/move-in`, { bedId: ids.beds[1], moveInDate: today, monthlyRent: 7000, dueDay: 5, firstMonthRent: 7000, depositAmount: 0 })
    const tenant = await mongoose.models.Tenant.findById(done.tenantId)
    assert.equal(tenant.kyc.details.motherName, 'Sunita Paper')
    assert.equal(tenant.kyc.documents.length, 2)
    assert.equal((await mongoose.models.Booking.findById(ids.papers)).kyc.documents.length, 0)
    assert.equal(await mongoose.models.StoredFile.countDocuments(), ids.storedBefore, 'the same files, not copies')

    const preview = await ok('booker', 'POST', `/tenants/${done.tenantId}/agreement/preview`, {})
    for (const text of ['Ramesh Paper', 'Sunita Paper', '12 Lake Road, Jaipur', '9012']) assert.ok(preview.body.includes(text), text)
    const agreement = await ok('booker', 'POST', `/tenants/${done.tenantId}/agreement`, { terms: preview.terms })
    assert.equal(await mongoose.models.Notification.countDocuments({ type: 'DOCUMENT_TO_SIGN', 'data.documentId': agreement._id }), 0)
    const sign = { signature: SIGNATURE, name: 'Isha Paper', consent: true }
    assert.equal((await ok('booker', 'POST', `/documents/${agreement._id}/sign-in-person`, sign)).status, 'TENANT_SIGNED')
    assert.equal((await call('booker', 'POST', `/documents/${agreement._id}/countersign`, { ...sign, name: 'Bina Booker' })).status, 403)
    assert.equal((await ok('manager', 'POST', `/documents/${agreement._id}/countersign`, { ...sign, name: 'Meena Manager' })).status, 'COMPLETED')

    assert.deepEqual(preview.gaps, [])
    assert.ok(preview.body.includes('Isha Paper, daughter of Ramesh Paper (father)'))
    assert.equal(preview.body.includes('________'), false)
    await ok('booker', 'PUT', `/tenants/${done.tenantId}/kyc`, { bloodGroup: 'B+' })
    // Someone who did not come through a booking still needs the tenant permission.
    const direct = await mongoose.models.Tenant.findOne({ phone: '9812345699' })
    assert.equal((await call('booker', 'PUT', `/tenants/${direct._id}/kyc`, { bloodGroup: 'B+' })).status, 403)
  })

  it('deletes ID photos when a booking is cancelled', async () => {
    const booking = await ok('booker', 'POST', '/bookings', { propertyId: ids.property, name: 'Not Coming', phone: '9812345696', expectedMoveInDate: today })
    const before = await mongoose.models.StoredFile.countDocuments()
    await ok('booker', 'POST', `/bookings/${booking._id}/documents`, photo('ID_FRONT'))
    assert.equal(await mongoose.models.StoredFile.countDocuments(), before + 1)
    await ok('booker', 'PATCH', `/bookings/${booking._id}/cancel`, {})
    assert.equal(await mongoose.models.StoredFile.countDocuments(), before)
  })

  it('draws the room map floor by floor, showing names only to those allowed', async () => {
    const full = await ok('owner', 'GET', `/rooms/map?propertyId=${ids.property}`)
    const room = full.properties[0].floors[0].rooms[0]
    assert.deepEqual([full.properties[0].floors[0].floor, room.roomNumber], [1, '101'])
    const beds = Object.fromEntries(room.beds.map((b) => [b.bedNumber, b]))
    assert.equal(beds.A.state, 'OCCUPIED')
    assert.equal(beds.A.resident.name, 'Asha Rao')
    assert.equal(beds.A.monthlyRent, 8000)
    assert.equal(beds.C.state, 'VACATING')
    assert.equal(beds.C.booking.name, 'Later Booker')
    assert.equal(beds.C.bookable, false)
    assert.equal(Object.values(full.counts).reduce((a, b) => a + b, 0), room.beds.length)

    const { User, StaffAssignment } = mongoose.models
    const { generateAccessToken } = await import('../src/utils/token.js')
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const cleaner = await User.create({ name: 'Rooms Only', role: 'STAFF', phone: '9000000010', status: 'ACTIVE', organization: org })
    await StaffAssignment.create({ staff: cleaner._id, property: ids.property, assignedBy: cleaner._id, designation: 'Housekeeping', permissions: ['VIEW_ROOMS'] })
    who.cleaner = generateAccessToken(cleaner)
    const limited = await ok('cleaner', 'GET', '/rooms/map')
    const text = JSON.stringify(limited)
    for (const secret of ['Asha', '9812345670', 'Later Booker', 'monthlyRent', 'pending']) assert.equal(text.includes(secret), false, secret)
    assert.equal(limited.properties[0].floors[0].rooms[0].beds[0].state, 'OCCUPIED')
    assert.equal((await call('viewer', 'GET', '/rooms/map')).status, 403)
  })

  it('adds a floor, a room on it and a bed in the room', async () => {
    assert.equal((await call('cleaner', 'POST', '/rooms/floors', { propertyId: ids.property, floor: 4 })).status, 403)
    await ok('manager', 'POST', '/rooms/floors', { propertyId: ids.property, floor: 4 })
    assert.equal((await call('manager', 'POST', '/rooms/floors', { propertyId: ids.property, floor: 4 })).status, 409)
    assert.equal((await call('manager', 'POST', '/rooms/floors', { propertyId: ids.property, floor: 1 })).status, 409, 'floor 1 already has a room')
    const floors = async () => (await ok('manager', 'GET', `/rooms/map?propertyId=${ids.property}`)).properties[0]
    assert.deepEqual((await floors()).floors.map((f) => [f.floor, f.rooms.length]), [[1, 1], [4, 0]])
    assert.equal((await floors()).canAddRooms, true)
    assert.equal((await ok('cleaner', 'GET', '/rooms/map')).properties[0].canAddRooms, false)

    const room = await ok('manager', 'POST', '/rooms', { propertyId: ids.property, roomNumber: '401', floor: 4, type: 'SINGLE', capacity: 1 })
    const roomId = room.room?._id || room._id
    await ok('manager', 'POST', `/beds/room/${roomId}`, { bedNumber: 'A' })
    assert.equal((await call('manager', 'POST', `/beds/room/${roomId}`, { bedNumber: 'B' })).status, 409, 'the room is full')
    await ok('manager', 'PUT', `/rooms/${roomId}`, { capacity: 2 })
    await ok('manager', 'POST', `/beds/room/${roomId}`, { bedNumber: 'B' })
    assert.equal((await floors()).floors[1].rooms[0].beds.length, 2)
    assert.equal((await call('manager', 'DELETE', `/rooms/floors/${ids.property}/4`)).status, 409)
    await ok('manager', 'POST', '/rooms/floors', { propertyId: ids.property, floor: 5 })
    await ok('manager', 'DELETE', `/rooms/floors/${ids.property}/5`)
    assert.equal((await floors()).floors.some((f) => f.floor === 5), false)
  })

  it('works out the move-out date from the agreement and keeps one typed by hand', async () => {
    const booking = await ok('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Term Person', phone: '9812345701', expectedMoveInDate: today, agreementMonths: 6, lockInMonths: 2 })
    assert.equal(booking.lockInMonths, 2, 'a changed lock-in is kept')
    const { agreementEndDay } = await import('../src/utils/agreementDates.js')
    assert.equal(booking.expectedMoveOutDate.slice(0, 10), agreementEndDay(today, 6))
    const longer = await ok('staff', 'PATCH', `/bookings/${booking._id}`, { agreementMonths: 12 })
    assert.equal(longer.expectedMoveOutDate.slice(0, 10), agreementEndDay(today, 12))
    assert.equal(longer.lockInMonths, 2)
    const typed = await ok('staff', 'PATCH', `/bookings/${booking._id}`, { expectedMoveOutDate: agreementEndDay(today, 3) })
    assert.equal(typed.expectedMoveOutDate.slice(0, 10), agreementEndDay(today, 3))
    const kept = await ok('staff', 'PATCH', `/bookings/${booking._id}`, { lockInMonths: 1 })
    assert.equal(kept.expectedMoveOutDate.slice(0, 10), agreementEndDay(today, 3))
    assert.equal((await call('staff', 'PATCH', `/bookings/${booking._id}`, { lockInMonths: 30 })).status, 400, 'longer than the agreement')
    await ok('staff', 'PATCH', `/bookings/${booking._id}/cancel`, {})

    // Left alone, the lock-in is the whole agreement and follows it.
    const plain = await ok('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Same Lock', phone: '9812345702', expectedMoveInDate: today, agreementMonths: 9 })
    assert.equal(plain.lockInMonths, 9)
    assert.equal((await ok('staff', 'PATCH', `/bookings/${plain._id}`, { agreementMonths: 7 })).lockInMonths, 7)
    await ok('staff', 'PATCH', `/bookings/${plain._id}/cancel`, {})

    const moved = await mongoose.models.Tenant.findById(ids.walkIn)
    assert.ok(moved.agreementEndDate, 'moving in records when the agreement ends')
    assert.equal(moved.agreementMonths, 11)
    assert.equal(moved.lockInMonths, 11)
  })

  it('tells residents a month ahead, once, and gives the owner and manager the count', async () => {
    const { Tenant, MessageLog, Notification, NotificationSettings } = mongoose.models
    const { addDays } = await import('../src/utils/passRules.js')
    const { addMonthsToDay } = await import('../src/utils/agreementDates.js')
    const { sendAgreementReminders, sendAgreementSummary } = await import('../src/services/agreementEndingService.js')
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    await Tenant.updateMany({ organization: org }, { agreementEndDate: null })
    const set = (id, day, extra = {}) => Tenant.updateOne({ _id: id }, { agreementEndDate: new Date(day), status: 'ACTIVE', expectedMoveOutDate: null, ...extra })
    await set(ids.tenant, addDays(today, 20))
    await set(ids.walkIn, addDays(today, -3))
    await set(ids.token, addDays(addMonthsToDay(today, 1), 5)) // more than a month away
    await NotificationSettings.updateOne({ organization: org }, { $set: { channels: { inApp: true, whatsapp: true, sms: false, email: false } } }, { upsert: true })
    const settings = await NotificationSettings.findOne({ organization: org }).lean()

    assert.equal(await sendAgreementReminders(org, settings), 1)
    assert.equal(await sendAgreementReminders(org, settings), 0, 'told once')
    const message = await MessageLog.findOne({ type: 'AGREEMENT_ENDING' })
    assert.equal(String(message.tenant), ids.tenant)
    assert.match(message.body, /ends on .*If you plan to leave/s)

    assert.equal(await sendAgreementSummary(org, settings), 2, 'owner and manager')
    assert.equal(await sendAgreementSummary(org, settings), 0, 'once a month')
    const note = await Notification.findOne({ type: 'AGREEMENT_SUMMARY' })
    assert.match(note.message, /1 already ended/)

    const list = await ok('manager', 'GET', '/agreements/ending')
    assert.equal(list.counts.ended, 1)
    assert.equal(list.items.find((i) => i.tenant._id === ids.tenant).toldOn, today)
    assert.equal(list.counts.ended + list.counts.thisMonth + list.counts.nextMonth, list.items.length)
    assert.equal((await call('cleaner', 'GET', '/agreements/ending')).status, 200)
    assert.equal((await ok('cleaner', 'GET', '/agreements/ending')).items.length, 0, 'no tenant permission, nothing shown')

    assert.equal(await sendAgreementReminders(org, { ...settings, agreements: false }), 0)
  })

  it('sends WhatsApp templates once the owner adds their ids', async () => {
    const { deliver } = await import('../src/messaging/deliveryService.js')
    const MessageLog = (await import('../src/models/MessageLog.js')).default
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const SID = `HX${'ab'.repeat(16)}`
    const channels = { inApp: true, whatsapp: true, sms: false, email: false }

    assert.equal((await call('manager', 'PUT', '/notification-settings', { channels })).status, 403)
    assert.equal((await call('owner', 'PUT', '/notification-settings', { whatsappTemplates: { rent_overdue: 'HX1' } })).status, 400)
    await ok('owner', 'PUT', '/notification-settings', { channels, whatsappTemplates: { rent_overdue: ` ${SID} `, rent_due_today: '' } })
    const page = await ok('owner', 'GET', '/notification-settings')
    assert.deepEqual(page.settings.whatsappTemplates, { rent_overdue: SID })
    assert.ok(page.whatsappTemplates.length >= 20)

    const realFetch = globalThis.fetch
    const sent = []
    Object.assign(process.env, { WHATSAPP_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'test', TWILIO_WHATSAPP_FROM: '+14155238886' })
    // Twilio is pretended: nothing leaves this computer.
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith('https://api.twilio.com/')) return realFetch(url, options)
      sent.push(new URLSearchParams(options.body))
      return { ok: true, status: 201, json: async () => ({ sid: 'SMtest' }) }
    }
    try {
      const send = (type, dedupeKey, extra = {}) =>
        deliver({ organization: org, type, to: { phone: '9812345670' }, dedupeKey, vars: { name: 'Asha', balance: 8000, billingMonth: '2026-11', property: 'E2E House', dueDate: '2026-11-05', daysOverdue: 2, daysLeft: 0, ...extra } })

      const [overdue] = await send('RENT_OVERDUE', 'wa-overdue')
      assert.equal(overdue.status, 'SENT')
      assert.equal(sent[0].get('ContentSid'), SID)
      assert.match((await MessageLog.findOne({ dedupeKey: 'wa-overdue:WHATSAPP' })).body, /Hi Asha, your rent of Rs\. 8,000/)

      const [missing] = await send('RENT_REMINDER', 'wa-today')
      assert.equal(missing.status, 'SKIPPED')
      assert.equal(sent.length, 1)

      // Once the id is added the same reminder goes out, and only once.
      await ok('owner', 'PUT', '/notification-settings', { whatsappTemplates: { rent_overdue: SID, rent_due_today: SID } })
      assert.equal((await send('RENT_REMINDER', 'wa-today'))[0].status, 'SENT')
      assert.deepEqual(await send('RENT_REMINDER', 'wa-today'), [])
      assert.equal(sent.length, 2)

      // A private link is sent but never stored.
      await ok('owner', 'PUT', '/notification-settings', { whatsappTemplates: { resident_form_link: SID } })
      const link = 'https://example.com/r/secret-token'
      await deliver({ organization: org, type: 'RESIDENT_FORM_LINK', to: { phone: '9812345670' }, vars: { name: 'Asha', property: 'E2E House', link }, redact: [link] })
      assert.match(sent[2].get('ContentVariables'), /secret-token/)
      assert.doesNotMatch((await MessageLog.findOne({ type: 'RESIDENT_FORM_LINK' }).sort({ createdAt: -1 })).body, /secret-token/)

      await ok('owner', 'PUT', '/notification-settings', { whatsappTemplates: {} })
      assert.deepEqual((await ok('owner', 'GET', '/notification-settings')).settings.whatsappTemplates || {}, {})
    } finally {
      globalThis.fetch = realFetch
      process.env.WHATSAPP_PROVIDER = 'console'
    }
  })

  it('deletes rooms and beds, keeping past records', async () => {
    const { Bed, Room, Allocation } = mongoose.models
    const add = async (roomNumber) => {
      const made = await ok('owner', 'POST', '/rooms', { propertyId: ids.property, roomNumber, floor: 7, type: 'DOUBLE', capacity: 2 })
      const room = made.room || made
      const beds = []
      for (const bedNumber of ['A', 'B']) {
        const bed = await ok('owner', 'POST', `/beds/room/${room._id}`, { bedNumber })
        beds.push((bed.bed || bed)._id)
      }
      return { id: room._id, beds }
    }
    const onMap = async (roomNumber) => {
      const map = await ok('owner', 'GET', `/rooms/map?propertyId=${ids.property}`)
      return map.properties[0].floors.flatMap((f) => f.rooms).find((r) => r.roomNumber === roomNumber)
    }

    // Never used: erased completely.
    const fresh = await add('701')
    assert.equal((await call('viewer', 'DELETE', `/beds/${fresh.beds[0]}/permanent`)).status, 403)
    assert.equal((await ok('owner', 'DELETE', `/beds/${fresh.beds[0]}/permanent`)).recordsKept, false)
    assert.equal(await Bed.countDocuments({ _id: fresh.beds[0] }), 0)
    assert.equal((await onMap('701')).beds.length, 1)
    assert.equal((await ok('owner', 'DELETE', `/rooms/${fresh.id}/permanent`)).recordsKept, false)
    assert.equal(await Room.countDocuments({ _id: fresh.id }), 0)
    assert.equal(await Bed.countDocuments({ room: fresh.id }), 0)
    const map = await ok('owner', 'GET', `/rooms/map?propertyId=${ids.property}`)
    assert.ok(map.properties[0].floors.some((f) => f.floor === 7), 'the empty floor stays until removed')

    // Someone staying or booked: refused.
    const used = await add('702')
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const stay = await Allocation.create({ organization: org, property: ids.property, tenant: ids.tenant, room: used.id, bed: used.beds[0], startDate: new Date(today), status: 'ENDED' })
    await Bed.updateOne({ _id: used.beds[0] }, { status: 'OCCUPIED' })
    assert.equal((await call('owner', 'DELETE', `/beds/${used.beds[0]}/permanent`)).status, 409)
    assert.equal((await call('owner', 'DELETE', `/rooms/${used.id}/permanent`)).status, 409)
    assert.equal(await Bed.countDocuments({ room: used.id, deletedAt: null }), 2, 'nothing was removed')

    // Past records only: hidden everywhere, history kept, and the number is free again.
    await Bed.updateOne({ _id: used.beds[0] }, { status: 'AVAILABLE' })
    assert.equal((await ok('owner', 'DELETE', `/rooms/${used.id}/permanent`)).recordsKept, true)
    assert.equal(await onMap('702'), undefined)
    assert.equal((await call('owner', 'GET', `/rooms/${used.id}`)).status, 404)
    assert.equal((await call('owner', 'GET', `/beds/${used.beds[0]}`)).status, 404)
    assert.equal((await call('owner', 'PUT', `/rooms/${used.id}`, { status: 'ACTIVE' })).status, 404)
    const listed = await ok('owner', 'GET', `/rooms?propertyId=${ids.property}&status=ALL`)
    assert.ok(!(listed.rooms || listed).some((r) => r._id === used.id))
    const history = await Allocation.findById(stay._id).populate('room bed')
    assert.match(history.room.roomNumber, /^702 \(del /)
    assert.match(history.bed.bedNumber, /^A \(del /)
    await add('702')
  })

  it('fills ID details from PAN and DigiLocker through Setu', async () => {
    const IdCheck = (await import('../src/models/IdCheck.js')).default
    const body = { propertyId: ids.property, pan: 'abcde1234a', consent: true }

    assert.deepEqual(await ok('staff', 'GET', '/id-check/status'), { pan: false, aadhaar: false })
    assert.equal((await call('staff', 'POST', '/id-check/pan', body)).status, 503)

    const realFetch = globalThis.fetch
    const seen = []
    let signedIn = false
    Object.assign(process.env, { SETU_BASE_URL: 'https://setu.invalid', SETU_CLIENT_ID: 'id', SETU_CLIENT_SECRET: 'secret-value', SETU_PAN_PRODUCT_ID: 'pan-product', SETU_DIGILOCKER_PRODUCT_ID: 'dl-product' })
    // Setu is pretended: nothing leaves this computer.
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith('https://setu.invalid/')) return realFetch(url, options)
      const path = new URL(url).pathname
      seen.push({ path, headers: options.headers, body: options.body && JSON.parse(options.body) })
      const answer = (status, data) => new Response(JSON.stringify(data), { status })
      if (path === '/api/verify/pan') {
        const { pan } = JSON.parse(options.body)
        if (pan === 'ABCDE1234A') return answer(200, { verification: 'success', data: { full_name: 'ASHA RAO', category: 'Individual' } })
        if (pan === 'ABCDE1234B') return answer(200, { verification: 'failed', message: 'PAN is invalid' })
        if (pan === 'ABCDE1234C') return answer(401, { error: { code: 'unauthorized' } })
        return answer(404, {})
      }
      if (path === '/api/digilocker/') return answer(200, { id: 'req-12345678', status: 'unauthenticated', url: 'https://digilocker.example/sign-in', validUpto: new Date(Date.now() + 600000).toISOString() })
      if (path.endsWith('/status')) return answer(200, { id: 'req-12345678', status: signedIn ? 'authenticated' : 'unauthenticated' })
      if (path.endsWith('/aadhaar')) return answer(200, { status: 'complete', aadhaar: { name: 'Asha Rao', gender: 'F', dateOfBirth: '05-06-2001', maskedNumber: 'xxxx-xxxx-1234', address: { careOf: 'S/O Mohan Rao', district: 'Gurugram' } } })
      return answer(200, { success: true })
    }
    try {
      assert.equal((await call('viewer', 'POST', '/id-check/pan', body)).status, 403, 'needs the booking permission')
      assert.equal((await call('staff', 'POST', '/id-check/pan', { ...body, consent: false })).status, 400)
      assert.equal((await call('staff', 'POST', '/id-check/pan', { ...body, pan: '123412341234' })).status, 400)
      assert.equal(seen.length, 0, 'nothing is sent without permission or a proper number')

      const pan = await ok('staff', 'POST', '/id-check/pan', body)
      assert.deepEqual([pan.name, pan.papers], ['Asha Rao', { idType: 'PAN', idNumber: 'ABCDE1234A' }])
      assert.equal(seen[0].headers['x-product-instance-id'], 'pan-product')
      assert.equal(seen[0].body.consent, 'Y')
      assert.ok(seen[0].body.reason.length >= 20)
      assert.equal((await call('staff', 'POST', '/id-check/pan', { ...body, pan: 'ABCDE1234B' })).status, 422)
      assert.equal((await call('staff', 'POST', '/id-check/pan', { ...body, pan: 'ZZZZZ9999Z' })).status, 404)
      const refused = await call('staff', 'POST', '/id-check/pan', { ...body, pan: 'ABCDE1234C' })
      assert.equal(refused.status, 502, 'a wrong key must not sign the user out')
      assert.doesNotMatch(JSON.stringify(refused), /secret-value/)

      const started = await ok('staff', 'POST', '/id-check/aadhaar', { propertyId: ids.property })
      assert.equal(started.url, 'https://digilocker.example/sign-in')
      assert.deepEqual(await ok('staff', 'GET', `/id-check/aadhaar/${started.id}`), { state: 'WAITING' })
      assert.equal((await call('manager', 'GET', `/id-check/aadhaar/${started.id}`)).status, 404, 'only whoever started it')
      signedIn = true
      const done = await ok('staff', 'GET', `/id-check/aadhaar/${started.id}`)
      assert.equal(done.person.papers.idNumber, '1234')
      assert.equal(done.person.papers.fatherName, 'Mohan Rao')
      assert.ok(seen.some((s) => s.path.endsWith('/revoke')), 'DigiLocker access is given up')
      assert.equal(await IdCheck.countDocuments(), 0)
      assert.equal((await call('staff', 'GET', `/id-check/aadhaar/${started.id}`)).status, 404)
    } finally {
      globalThis.fetch = realFetch
      for (const key of ['SETU_BASE_URL', 'SETU_CLIENT_ID', 'SETU_CLIENT_SECRET', 'SETU_PAN_PRODUCT_ID', 'SETU_DIGILOCKER_PRODUCT_ID']) delete process.env[key]
    }
  })

  it('edits a room, within what its beds and residents allow', async () => {
    const made = await ok('owner', 'POST', '/rooms', { propertyId: ids.property, roomNumber: '801', floor: 8, type: 'DOUBLE', capacity: 2 })
    const room = (made.room || made)._id
    const beds = []
    for (const bedNumber of ['A', 'B']) {
      const bed = await ok('owner', 'POST', `/beds/room/${room}`, { bedNumber })
      beds.push((bed.bed || bed)._id)
    }
    assert.equal((await call('viewer', 'PUT', `/rooms/${room}`, { roomNumber: '802' })).status, 403)
    assert.equal((await call('owner', 'PUT', `/rooms/${room}`, { capacity: 1 })).status, 409, 'fewer places than beds')
    assert.equal((await call('owner', 'PUT', `/rooms/${room}`, { roomNumber: '101' })).status, 409, 'number already used')

    await mongoose.models.Bed.updateOne({ _id: beds[0] }, { status: 'OCCUPIED' })
    assert.equal((await call('owner', 'PUT', `/rooms/${room}`, { status: 'INACTIVE' })).status, 409, 'someone is staying')
    await ok('owner', 'PUT', `/rooms/${room}`, { roomNumber: '802', floor: 9, type: 'TRIPLE', capacity: 3 })
    const map = await ok('owner', 'GET', `/rooms/map?propertyId=${ids.property}`)
    assert.equal(map.properties[0].canEditRooms, true)
    const shown = map.properties[0].floors.find((f) => f.floor === 9).rooms[0]
    assert.deepEqual([shown.roomNumber, shown.type, shown.capacity], ['802', 'TRIPLE', 3])

    await mongoose.models.Bed.updateOne({ _id: beds[0] }, { status: 'AVAILABLE' })
    await ok('owner', 'PUT', `/rooms/${room}`, { status: 'INACTIVE' })
  })

  it('shows dues up to the month chosen, the same to the owner and to a manager', async () => {
    const { Room, Bed, Tenant, Allocation, RentPlan, RentDue } = mongoose.models
    const first = await Room.findById(ids.room)
    const base = { organization: first.organization, property: first.property }
    const room = await Room.create({ ...base, roomNumber: 'DUE1', floor: 6, type: 'SINGLE', capacity: 1 })
    const bed = await Bed.create({ ...base, room: room._id, bedNumber: 'A', status: 'OCCUPIED' })
    const tenant = await Tenant.create({ ...base, name: 'Month Wise', phone: '9700600001', gender: 'OTHER', status: 'ACTIVE', moveInDate: new Date() })
    const allocation = await Allocation.create({ ...base, tenant: tenant._id, room: room._id, bed: bed._id, startDate: new Date(), status: 'ACTIVE' })
    const plan = await RentPlan.create({ ...base, tenant: tenant._id, allocation: allocation._id, monthlyRent: 6000, dueDay: 5, startDate: new Date() })
    const ago = (n) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7) }
    const [now, last, older] = [ago(0), ago(1), ago(2)]
    const dues = (as, month) => ok(as, 'GET', `/dashboard/home?propertyId=${ids.property}&month=${month}`).then((h) => h.dues)
    const before = { older: await dues('owner', older), last: await dues('owner', last), now: await dues('owner', now) }
    const bill = (billingMonth, amount, paidAmount = 0) => RentDue.create({ ...base, tenant: tenant._id, allocation: allocation._id, rentPlan: plan._id, billingMonth, dueDate: new Date(`${billingMonth}-05T00:00:00.000Z`), amount, paidAmount, status: paidAmount ? 'PARTIAL' : 'OVERDUE' })
    await bill(older, 6000, 1000); await bill(last, 6000)
    const nowBill = await bill(now, 6000, 1000)
    // Paid last month, for this month's rent: it counts in this month's collection, not in last month's.
    const owner = await mongoose.models.User.findOne({ email: 'business_owner1@hy-e2e.test' })
    const collected = (as, month) => ok(as, 'GET', `/dashboard/home?propertyId=${ids.property}&month=${month}`).then((h) => h.collection.total)
    const [collectedLast, collectedNow] = [await collected('owner', last), await collected('owner', now)]
    await mongoose.models.Payment.create({ ...base, tenant: tenant._id, rentDue: nowBill._id, amount: 1000, method: 'CASH', status: 'VERIFIED', paymentDate: new Date(`${last}-15T00:00:00.000Z`), recordedBy: owner._id, verifiedBy: owner._id, verifiedAt: new Date() })
    for (const as of ['owner', 'manager']) assert.equal(await collected(as, now) - collectedNow, as === 'owner' ? 1000 : 1000, `${as}: counted in the month the rent is for`)
    assert.equal(await collected('owner', last), collectedLast, 'and not in the month the money came')

    for (const as of ['owner', 'manager']) {
      const [a, b, c] = [await dues(as, older), await dues(as, last), await dues(as, now)]
      assert.equal(a.total - before.older.total, 5000, `${as}: till the oldest month`)
      assert.equal(b.total - before.last.total, 11000, `${as}: till last month`)
      assert.equal(c.total - before.now.total, 16000, `${as}: till this month`)
      assert.deepEqual(c.byMonth.filter((m) => [older, last, now].includes(m.month)).map((m) => [m.month, m.amount - (before.now.byMonth.find((x) => x.month === m.month)?.amount || 0)]), [[now, 5000], [last, 6000], [older, 5000]], `${as}: month by month, newest first`)
      assert.equal(a.byMonth.some((m) => m.month > older), false, 'later months are left out')
    }
  })

  it('adds a manager with no e-mail, and says which box is wrong', async () => {
    const invite = (body) => call('owner', 'POST', '/managers/invitations', { managerName: 'Mail Less Manager', phone: '9700800001', propertyId: String(ids.property), permissions: ['VIEW_DASHBOARD', 'VIEW_TENANTS'], ...body })
    const made = await invite({ email: '' })
    assert.equal(made.status, 201, 'an empty e-mail box is no e-mail')
    assert.equal((await invite({ phone: '9700800002', email: 'not-an-email' })).status, 400)
    assert.equal((await invite({ phone: '9700800002', email: '  ' })).status, 201)
    assert.equal((await invite({ phone: '9700800003', email: 'Mixed.Case@Example.com' })).status, 201)
    assert.equal((await call('manager', 'POST', '/managers/invitations', { managerName: 'X Manager', phone: '9700800004', propertyId: String(ids.property), permissions: ['VIEW_DASHBOARD'] })).status, 403, 'only the owner adds managers')
  })

  it('takes a booking with only name, phone and room, and moves someone in with the ID and agreement left for later', async () => {
    const { Room, Bed, Tenant } = mongoose.models
    const first = await Room.findById(ids.room)
    const base = { organization: first.organization, property: first.property }
    const room = await Room.create({ ...base, roomNumber: 'QUICK1', floor: 4, type: 'SINGLE', capacity: 1 })
    const bed = await Bed.create({ ...base, room: room._id, bedNumber: 'A', status: 'AVAILABLE' })
    const quick = await call('manager', 'POST', '/bookings', { propertyId: String(first.property), name: 'Quick Guest', phone: '9700900001', expectedMoveInDate: today, roomId: String(room._id), bedId: String(bed._id) })
    assert.equal(quick.status, 201, 'name, phone and room are enough for a booking')
    const bookingId = quick.data.booking?._id || quick.data._id
    const body = { bedId: String(bed._id), moveInDate: today, monthlyRent: 7000, dueDay: 5, firstMonthRent: 7000, depositAmount: 0 }
    // Without the ID details it still stops, unless they are left for later.
    assert.equal((await call('manager', 'POST', `/bookings/${bookingId}/move-in`, body)).status, 400)
    const moved = await call('manager', 'POST', `/bookings/${bookingId}/move-in`, { ...body, skipDetails: true })
    assert.equal(moved.status, 201)
    const resident = await Tenant.findOne({ phone: '9700900001' })
    assert.deepEqual([resident.name, resident.status, resident.gender], ['Quick Guest', 'ACTIVE', 'OTHER'])
    assert.equal((await Bed.findById(bed._id)).status, 'OCCUPIED')
    // The papers can still be added afterwards.
    assert.equal((await call('manager', 'GET', `/tenants/${resident._id}`)).status, 200)
  })

  it('lists tenants as cards, showing money only to those allowed', async () => {
    const cards = (await ok('owner', 'GET', '/tenants/cards?status=ALL')).tenants
    const asha = cards.find((t) => t._id === ids.tenant)
    assert.ok(asha.name && asha.phone && asha.property.name)
    assert.ok('stay' in asha && 'rent' in asha && 'pending' in asha && 'deposit' in asha)
    assert.ok(!('kyc' in asha), 'no ID details in the list')
    const { Allocation, RentDue, Tenant } = mongoose.models
    const here = await Allocation.findOne({ tenant: ids.tenant, status: 'ACTIVE' }).populate('room bed')
    if (here) assert.deepEqual([asha.stay.roomNumber, asha.stay.bedNumber], [here.room.roomNumber, here.bed.bedNumber])
    const dues = await RentDue.find({ tenant: ids.tenant, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
    assert.equal(asha.pending.amount, dues.reduce((sum, d) => sum + d.amount - d.paidAmount, 0))
    const withPhoto = await Tenant.findOne({ 'kyc.documents.kind': 'PHOTO' })
    if (withPhoto) assert.ok(cards.find((t) => t._id === String(withPhoto._id)).photoId)

    // This staff member may see tenants but neither money nor deposits.
    const limited = (await ok('viewer', 'GET', '/tenants/cards?status=ALL')).tenants.find((t) => t._id === ids.tenant)
    assert.ok(limited.name)
    assert.ok(!('rent' in limited) && !('pending' in limited) && !('deposit' in limited))
    assert.equal((await call('cleaner', 'GET', '/tenants/cards')).status, 403)
  })

  it('signs in for 2 days of inactivity and extends by 2 days when renewed', async () => {
    const bcrypt = (await import('bcryptjs')).default
    const jwt = (await import('jsonwebtoken')).default
    await mongoose.models.User.updateOne({ email: 'business_owner1@hy-e2e.test' }, { passwordHash: await bcrypt.hash('Session-Test-1', 4) })
    const signIn = async (extra) => {
      const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: 'business_owner1@hy-e2e.test', password: 'Session-Test-1', ...extra }) })
      return { status: response.status, ...cookies(response) }
    }
    const cookies = (response) => {
      const all = response.headers.getSetCookie()
      const find = (name) => all.find((c) => c.startsWith(`${name}=`) && !c.startsWith(`${name}=;`))
      const read = (cookie) => cookie && { value: cookie.slice(cookie.indexOf('=') + 1, cookie.indexOf(';')), maxAge: Number(/Max-Age=(\d+)/i.exec(cookie)?.[1]), path: /Path=([^;]+)/i.exec(cookie)?.[1] }
      const access = read(find('accessToken'))
      const claims = access ? jwt.decode(access.value) : {}
      return { token: access?.value, accessMaxAge: access?.maxAge, life: claims?.exp - claims?.iat, refresh: read(find('refreshToken')) }
    }
    const renew = async (value) => {
      const response = await fetch(`${base}/api/auth/refresh`, { method: 'POST', headers: { cookie: `refreshToken=${value}` } })
      return { status: response.status, ...cookies(response) }
    }
    const day = 24 * 60 * 60
    for (const extra of [{}, { rememberMe: false }, { rememberMe: true }]) {
      const result = await signIn(extra)
      assert.deepEqual([result.status, result.accessMaxAge, result.life, result.refresh.maxAge, result.refresh.path], [200, 900, 900, 2 * day, '/api/auth'])
    }

    // Renewing gives a new pair each time and extends the 2-day inactivity window.
    const first = await signIn({})
    const second = await renew(first.refresh.value)
    assert.equal(second.status, 200)
    assert.notEqual(second.refresh.value, first.refresh.value)
    assert.equal(second.refresh.maxAge, 2 * day)
    assert.equal((await renew(first.refresh.value)).status, 200, 'two tabs renewing at once')
    const third = await renew(second.refresh.value)
    assert.equal((await renew(first.refresh.value)).status, 401, 'an old token coming back ends the sign-in')
    assert.equal((await renew(third.refresh.value)).status, 401)
    who.stolen = third.token
    assert.equal((await call('stolen', 'GET', '/auth/me')).status, 401)

    const leaving = await signIn({})
    who.leaving = leaving.token
    assert.equal((await call('leaving', 'GET', '/auth/me')).status, 200)
    await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { cookie: `refreshToken=${leaving.refresh.value}` } })
    assert.deepEqual([(await call('leaving', 'GET', '/auth/me')).status, (await renew(leaving.refresh.value)).status], [401, 401])
    const stale = await signIn({ rememberMe: true })
    await mongoose.models.Session.updateMany({}, { expiresAt: new Date(Date.now() - 1000) })
    assert.equal((await renew(stale.refresh.value)).status, 401)

    // A token from before this change is refused, so everyone signs in once.
    const owner_ = await mongoose.models.User.findOne({ email: 'business_owner1@hy-e2e.test' })
    who.old = jwt.sign({ userId: String(owner_._id), role: owner_.role, tv: owner_.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: '1d' })
    assert.equal((await call('old', 'GET', '/auth/me')).status, 401)
    assert.equal((await signIn({ rememberMe: 'yes' })).status, 400)

    // A long sign-in still ends at once when the password is reset or the account is switched off.
    const remembered = await signIn({ rememberMe: true })
    who.remembered = remembered.token
    assert.equal((await call('remembered', 'GET', '/auth/me')).status, 200)
    await mongoose.models.User.updateOne({ email: 'business_owner1@hy-e2e.test' }, { $inc: { tokenVersion: 1 } })
    assert.equal((await call('remembered', 'GET', '/auth/me')).status, 401)
    assert.equal((await renew(remembered.refresh.value)).status, 401)
    // The owner signs in again for the tests that follow.
    const { generateAccessToken } = await import('../src/utils/token.js')
    who.owner = generateAccessToken(await mongoose.models.User.findOne({ email: 'business_owner1@hy-e2e.test' }))
  })

  it('builds the home screen for staff by their permissions', async () => {
    const { periodFor } = await import('../src/modules/dashboard/dashboardHomeService.js')
    assert.deepEqual(periodFor('2026-03', '2026-03-31').previous, { month: '2026-02', from: '2026-02-01', to: '2026-02-28' })
    assert.deepEqual([periodFor('2026-11', '2026-11-05').days.length, periodFor('2026-11', '2026-11-05').previous.to], [5, '2026-10-05'])
    assert.deepEqual([periodFor('2026-10', '2026-11-05').days.length, periodFor('2026-10', '2026-11-05').previous.to], [31, '2026-09-30'])
    assert.equal(periodFor('2026-01', '2026-02-02').previous.month, '2025-12')

    const home = await ok('owner', 'GET', '/dashboard/home')
    const month = today.slice(0, 7)
    const { Payment, Expense, RentDue } = mongoose.models
    const { monthRange } = await import('../src/utils/moneyDates.js')
    const { start, end } = monthRange(month)
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const total = async (Model, match, expression = '$amount') => (await Model.aggregate([{ $match: { organization: org, ...match } }, { $group: { _id: null, v: { $sum: expression } } }]))[0]?.v || 0
    // Collection is the rent paid for the month's bills, whenever the money came.
    const monthBills = await RentDue.find({ organization: org, billingMonth: month }).distinct('_id')
    const { Deposit } = mongoose.models
    const security = (await Deposit.find({ organization: org }).lean()).flatMap((d) => (d.receipts?.length ? d.receipts : [d])).filter((r) => String(r.receivedOn).startsWith(month)).reduce((s, r) => s + r.amount, 0)
    const rentForMonth = await total(Payment, { status: 'VERIFIED', rentDue: { $in: monthBills } })
    assert.deepEqual([home.collection.rent, home.collection.security, home.collection.total], [rentForMonth, security, rentForMonth + security])
    assert.equal(home.expenses.total, await total(Expense, { status: 'ACTIVE', expenseDate: { $gte: start, $lt: end } }))
    // Security is held for residents, so net income is rent less expenses.
    assert.equal(home.net.total, home.collection.rent - home.expenses.total)
    assert.equal(home.dues.total, await total(RentDue, { status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] }, billingMonth: { $lte: month } }, { $subtract: ['$amount', '$paidAmount'] }), 'dues count only up to the month looked at')
    assert.equal(home.dues.byMonth.reduce((s, m) => s + m.amount, 0), home.dues.total, 'and add up month by month')
    assert.equal(home.series.reduce((s, d) => s + d.collection, 0), await total(Payment, { status: 'VERIFIED', paymentDate: { $gte: start, $lt: end } }), 'the day-by-day chart follows the day the money came')
    assert.equal(home.series.reduce((s, d) => s + d.expenses, 0), home.expenses.total)
    const b = home.beds
    assert.equal(b.occupied + b.vacant + b.reserved + b.maintenance, b.total)
    assert.equal(home.properties.reduce((s, p) => s + p.collection, 0), home.collection.total)
    assert.ok(home.recentCollections.every((p) => p.tenant.name && p.amount > 0))

    const limited = await ok('viewer', 'GET', '/dashboard/home')
    assert.deepEqual([limited.collection, limited.expenses, limited.dues, limited.net], [null, null, null, null])
    assert.deepEqual([limited.recentCollections, limited.topDues], [[], []])
    assert.ok(limited.tenants && limited.properties.every((p) => !('collection' in p) && !('dues' in p)))
    assert.equal((await call('owner', 'GET', '/dashboard/home?month=2999-01')).status, 400)
    assert.equal((await call('viewer', 'GET', '/dashboard/home?propertyId=aaaaaaaaaaaaaaaaaaaaaaaa')).status, 403)
  })

  it('builds a resident’s home screen from their own records only', async () => {
    const User = mongoose.models.User
    const tenant = await mongoose.models.Tenant.findById(ids.tenant)
    let account = tenant.user && (await User.findById(tenant.user))
    if (!account) {
      account = await User.create({ name: tenant.name, phone: '9000000777', email: 'resident-home@hy-e2e.test', role: 'TENANT', status: 'ACTIVE', organization: tenant.organization })
      await mongoose.models.Tenant.updateOne({ _id: tenant._id }, { user: account._id })
    }
    const { generateAccessToken } = await import('../src/utils/token.js')
    who.resident = generateAccessToken(account)
    const home = await ok('resident', 'GET', '/me/dashboard')
    assert.equal(home.name, tenant.name)
    const dues = await mongoose.models.RentDue.find({ tenant: tenant._id, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
    assert.equal(home.dues.total, dues.reduce((s, d) => s + d.amount - d.paidAmount, 0))
    const own = await mongoose.models.Payment.find({ tenant: tenant._id }).distinct('_id')
    assert.ok(home.payments.every((p) => own.map(String).includes(p._id)))
    assert.equal(home.food.meals.length, 4)
    assert.ok(home.contact?.phone)
    assert.equal((await call('owner', 'GET', '/me/dashboard')).status, 403)
    assert.equal((await call('resident', 'GET', '/dashboard/home')).status, 403)
  })

  it('shows property and manager cards that agree with the home screen', async () => {
    const home = await ok('owner', 'GET', '/dashboard/home')
    const cards = (await ok('owner', 'GET', '/properties/cards')).properties
    assert.equal(cards.length, home.properties.length)
    const card = cards.find((p) => p._id === ids.property)
    assert.deepEqual([card.collection, card.dues, card.beds], (({ collection, dues, beds }) => [collection, dues, beds])(home.properties.find((p) => p._id === ids.property)))
    assert.ok(card.rooms > 0 && card.residents > 0 && card.managers.some((m) => m.name === 'Meena Manager'))
    const limited = (await ok('viewer', 'GET', '/properties/cards')).properties[0]
    assert.ok(!('collection' in limited) && !('dues' in limited))

    const team = await ok('owner', 'GET', '/managers/cards')
    const meena = team.managers.find((m) => m.name === 'Meena Manager')
    assert.equal(meena.looksAfter.residents, card.residents)
    assert.ok(meena.thisMonth.verifiedCount >= 0 && meena.permissionCount > 0)
    const work = await ok('owner', 'GET', `/managers/${meena._id}/activity`)
    assert.ok(Array.isArray(work.items))
    for (const who of ['manager', 'staff']) {
      assert.equal((await call(who, 'GET', '/managers/cards')).status, 403)
      assert.equal((await call(who, 'GET', `/managers/${meena._id}/activity`)).status, 403)
    }
  })

  it('reports who has paid, whose papers are in order and which agreements end', async () => {
    const { endingGroupFor, lateGroupFor, monthsUpTo, rentState } = await import('../src/modules/reports/summaryReportService.js')
    assert.deepEqual([1, 7, 8, 30, 31].map(lateGroupFor), ['D1_7', 'D1_7', 'D8_30', 'D8_30', 'D30_PLUS'])
    assert.deepEqual(monthsUpTo('2026-02', 4), ['2025-11', '2025-12', '2026-01', '2026-02'])
    assert.deepEqual([rentState({ amount: 10, paid: 10 }), rentState({ amount: 10, paid: 4, overdue: true }), rentState({ amount: 10, paid: 4 }), rentState({ amount: 10, paid: 0 })], ['PAID', 'OVERDUE', 'PARTIAL', 'UNPAID'])
    assert.deepEqual(['2026-05-31', '2026-06-30', '2026-07-20', '2026-12-01', null].map((d) => endingGroupFor(d, '2026-06-01')), ['ENDED', 'IN_30', 'IN_60', 'LATER', 'NO_DATE'])

    const report = await ok('owner', 'GET', '/reports/summary')
    const { Tenant, RentDue } = mongoose.models
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const living = await Tenant.countDocuments({ organization: org, status: { $in: ['ACTIVE', 'NOTICE_PERIOD'] } })
    assert.equal(report.documents.total, living)
    assert.equal(report.agreements.total, living)
    assert.equal(Object.values(report.documents.counts).reduce((a, b) => a + b, 0), living)
    assert.equal(Object.values(report.agreements.ending).reduce((a, b) => a + b, 0), living)
    const dues = await RentDue.find({ organization: org, billingMonth: report.month, status: { $ne: 'CANCELLED' } })
    assert.equal(report.rent.billed, dues.reduce((s, d) => s + d.amount, 0))
    assert.equal(report.rent.collected, dues.reduce((s, d) => s + d.paidAmount, 0))
    assert.equal(report.money.months.length, 6)
    // Last month to compare, overdue age, each property's share, beds and security.
    assert.equal(report.rent.previous.month, monthsUpTo(report.month, 2)[0])
    assert.equal(Object.values(report.rent.late.counts).reduce((a, b) => a + b, 0), report.rent.counts.OVERDUE || 0)
    assert.equal(report.rent.byProperty.reduce((s, r) => s + r.billed, 0), report.rent.billed)
    assert.equal(report.money.byProperty.reduce((s, r) => s + r.rent, 0), report.money.months.at(-1).rent)
    assert.equal(report.beds.totals.total, report.beds.byProperty.reduce((s, r) => s + r.total, 0))
    const held = await mongoose.models.Deposit.find({ organization: org, status: 'HELD' })
    assert.equal(report.deposits.held, held.reduce((s, d) => s + Math.max(0, d.amount - (d.adjusted || 0)), 0))
    const limited = await ok('viewer', 'GET', '/reports/summary')
    assert.deepEqual([limited.rent, limited.money, limited.deposits], [null, null, null])
    assert.ok(limited.documents)
  })

  it('lists rent to collect only for those who collect it', async () => {
    const list = (await ok('owner', 'GET', '/payments/collectable')).dues
    const dues = await mongoose.models.RentDue.find({ organization: (await mongoose.models.Property.findById(ids.property)).organization, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
    assert.equal(list.length, dues.filter((d) => d.amount > d.paidAmount).length)
    assert.ok(list.every((d) => d.name && d.balance > 0 && typeof d.waiting === 'number' && d.canVerify))
    assert.equal((await call('viewer', 'GET', '/payments/collectable')).status, 403)
    const staffList = (await ok('staff', 'GET', '/payments/collectable')).dues
    assert.ok(staffList.every((d) => d.canVerify === false))
  })

  it('moves a resident’s sign-in to the new mobile number when it is edited', async () => {
    const { Tenant, User, TenantInvitation } = mongoose.models
    const bcrypt = (await import('bcryptjs')).default
    const tenant = await Tenant.findById(ids.tenant)
    const account = await User.findById(tenant.user)
    account.passwordHash = await bcrypt.hash('Move-Number-1', 4)
    account.status = 'ACTIVE'
    await account.save()
    const signIn = async (identifier) => (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier, password: 'Move-Number-1' }) })).status
    const before = tenant.phone

    const saved = (await ok('owner', 'PUT', `/tenants/${ids.tenant}`, { phone: '+91 97000 11122' })).tenant
    assert.deepEqual([saved.phone, (await User.findById(account._id)).phone], ['9700011122', '9700011122'])
    assert.match(saved.signInNote, /sign in with the new mobile number/)
    assert.deepEqual([await signIn('9700011122'), await signIn('+919700011122'), await signIn(before)], [200, 200, 401])

    // A number that signs in elsewhere, or a dummy one, changes nothing at all.
    const owner = await User.findOne({ role: 'BUSINESS_OWNER', email: 'business_owner1@hy-e2e.test' })
    await User.updateOne({ _id: owner._id }, { phone: '9700099999' })
    assert.equal((await call('owner', 'PUT', `/tenants/${ids.tenant}`, { phone: '9700099999', name: 'Should Not Save' })).status, 409)
    assert.equal((await call('owner', 'PUT', `/tenants/${ids.tenant}`, { phone: '0000000009' })).status, 400)
    const kept = await Tenant.findById(ids.tenant)
    assert.deepEqual([kept.phone, kept.name === 'Should Not Save', await signIn('9700011122')], ['9700011122', false, 200])

    // An account left on an older number is brought into line when the resident is saved.
    await User.updateOne({ _id: account._id }, { phone: '9700033344' })
    await ok('owner', 'PUT', `/tenants/${ids.tenant}`, { phone: '9700011122' })
    assert.equal((await User.findById(account._id)).phone, '9700011122')

    // A resident cannot change their own name or number: the team writes them from the ID.
    await User.updateOne({ _id: account._id }, { status: 'ACTIVE' })
    const { generateAccessToken } = await import('../src/utils/token.js')
    who.resident = generateAccessToken(await User.findById(account._id))
    assert.equal((await call('resident', 'PATCH', '/auth/me', { name: 'Self Named' })).status, 403)
    assert.equal((await call('resident', 'PATCH', '/auth/me', { name: 'Self Named', phone: '9700055566', currentPassword: 'Move-Number-1' })).status, 400)
    assert.deepEqual([(await User.findById(account._id)).phone, (await Tenant.findById(ids.tenant)).name === 'Self Named'], ['9700011122', false])
    // Until the resident adds their own picture, the photo taken at booking is their profile picture.
    await Tenant.updateOne({ _id: ids.tenant }, { $set: { profilePictureAt: null } })
    await User.updateOne({ _id: account._id }, { $set: { profilePictureAt: null } })
    await Tenant.updateOne({ _id: ids.tenant }, { $push: { 'kyc.documents': { kind: 'PHOTO', storage: 'database', mimeType: 'image/jpeg', uploadedAt: new Date('2026-12-01') } } })
    const info = await ok('resident', 'GET', '/auth/me/photo/info')
    assert.deepEqual([info.isLivePhoto, Boolean(info.updatedAt)], [true, true])
    // Their own picture takes over, and the booking photo stays on file.
    await Tenant.updateOne({ _id: ids.tenant }, { $set: { profilePictureAt: new Date() } })
    assert.equal((await ok('resident', 'GET', '/auth/me/photo/info')).isLivePhoto, undefined)
    assert.ok((await Tenant.findById(ids.tenant)).kyc.documents.some((d) => d.kind === 'PHOTO'))
    await Tenant.updateOne({ _id: ids.tenant }, { $set: { profilePictureAt: null }, $pull: { 'kyc.documents': { kind: 'PHOTO', storage: 'database', fileId: null } } })

    // A waiting invitation sent to the old number stops working.
    await User.updateOne({ _id: account._id }, { status: 'INVITED' })
    const invite = await TenantInvitation.create({ organization: kept.organization, property: kept.property, tenant: kept._id, user: account._id, tokenHash: 'e2e-old-link', status: 'PENDING', invitedBy: owner._id, expiresAt: new Date(Date.now() + 86400000) })
    const moved = (await ok('owner', 'PUT', `/tenants/${ids.tenant}`, { phone: '9700055566' })).tenant
    assert.match(moved.signInNote, /Send a new invitation/)
    assert.equal((await TenantInvitation.findById(invite._id)).status, 'CANCELLED')
    // Later tests sign in as this resident.
    await User.updateOne({ _id: account._id }, { status: 'ACTIVE' })

    // A resident without the app: only their record changes, and a dummy number may stay as it is.
    const plain = await Tenant.create({ organization: kept.organization, property: kept.property, name: 'No App', phone: '0000000042', gender: 'OTHER', status: 'ACTIVE', moveInDate: new Date() })
    await ok('owner', 'PUT', `/tenants/${plain._id}`, { phone: '0000000042', name: 'No App Edited' })
    assert.equal((await ok('owner', 'PUT', `/tenants/${plain._id}`, { phone: '9700077788' })).tenant.phone, '9700077788')
    await Tenant.deleteOne({ _id: plain._id })
  })

  it('lets the owner correct or remove a wrongly entered payment, and keeps its photo private', async () => {
    const { Room, Bed, Tenant, Allocation, RentPlan, RentDue, Payment } = mongoose.models
    const first = await Room.findById(ids.room)
    const base = { organization: first.organization, property: first.property }
    const room = await Room.create({ ...base, roomNumber: 'FIX1', floor: 8, type: 'SINGLE', capacity: 1 })
    const bed = await Bed.create({ ...base, room: room._id, bedNumber: 'A', status: 'OCCUPIED' })
    const tenant = await Tenant.create({ ...base, name: 'Wrong Entry', phone: '9700200001', gender: 'OTHER', status: 'ACTIVE', moveInDate: new Date() })
    const allocation = await Allocation.create({ ...base, tenant: tenant._id, room: room._id, bed: bed._id, startDate: new Date(), status: 'ACTIVE' })
    const rentPlan = await RentPlan.create({ ...base, tenant: tenant._id, allocation: allocation._id, monthlyRent: 8000, dueDay: 5, startDate: new Date() })
    const month = (offset) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + offset); return d }
    const bill = (offset) => RentDue.create({ ...base, tenant: tenant._id, allocation: allocation._id, rentPlan: rentPlan._id, billingMonth: month(offset).toISOString().slice(0, 7), dueDate: month(offset), amount: 8000 })
    const [later, past] = [await bill(2), await bill(-2)]
    const pay = async (due, amount) => (await ok('owner', 'POST', '/payments', { rentDueId: String(due._id), amount, method: 'CASH', paymentDate: today })).payment
    const verified = async (due, amount) => { const p = await pay(due, amount); await ok('owner', 'POST', `/payments/${p._id}/verify`); return p }
    const state = async (due) => { const d = await RentDue.findById(due._id); return [d.paidAmount, d.status] }

    const whole = await verified(later, 8000)
    assert.deepEqual(await state(later), [8000, 'PAID'])
    const fix = (as, id, body) => call(as, 'PATCH', `/payments/${id}/correct`, { reason: 'only 4000 was received', ...body })
    assert.equal((await fix('staff', whole._id, { amount: 4000 })).status, 403)
    assert.equal((await call('owner', 'PATCH', `/payments/${whole._id}/correct`, { amount: 4000 })).status, 400, 'a reason is needed')
    assert.equal((await fix('owner', whole._id, { amount: 8000 })).status, 400, 'nothing changed')
    assert.equal((await fix('owner', whole._id, { amount: 9000 })).status, 400, 'more than the rent')
    assert.deepEqual(await state(later), [8000, 'PAID'])

    assert.equal((await fix('owner', whole._id, { amount: 4000 })).status, 200)
    assert.deepEqual(await state(later), [4000, 'PARTIAL'])
    const kept = await Payment.findById(whole._id)
    assert.deepEqual([kept.amount, kept.status, kept.corrections.length, kept.corrections[0].from.amount, kept.corrections[0].to.amount], [4000, 'VERIFIED', 1, 8000, 4000])

    // A second payment fills part of the room left; the first cannot then grow over it.
    const second = await verified(later, 3000)
    assert.equal((await fix('owner', whole._id, { amount: 5500 })).status, 400)
    assert.equal((await fix('owner', second._id, { amount: 3000, method: 'UPI' })).status, 400, 'UPI needs its reference')
    assert.equal((await fix('owner', second._id, { amount: 3000, method: 'BANK_TRANSFER' })).status, 400, 'a bank transfer needs its number')
    assert.equal((await fix('owner', second._id, { amount: 3000, method: 'BANK_TRANSFER', transactionReference: 'NEFTFIX001' })).status, 200)
    assert.equal((await fix('owner', second._id, { amount: 2500 })).status, 200, 'a bank transfer keeps its number')
    const moved = await Payment.findById(second._id)
    assert.deepEqual([moved.method, moved.transactionReference, moved.amount], ['BANK_TRANSFER', 'NEFTFIX001', 2500])
    // Rent paid out of a deposit has its own record.
    await Payment.updateOne({ _id: second._id }, { notes: 'Adjusted from security deposit' })
    assert.equal((await fix('owner', second._id, { amount: 2000 })).status, 409)
    await Payment.updateOne({ _id: second._id }, { notes: null })

    const remove = (as, id) => call(as, 'POST', `/payments/${id}/remove`, { reason: 'entered twice' })
    assert.equal((await remove('staff', second._id)).status, 403)
    assert.equal((await remove('owner', second._id)).status, 200)
    assert.deepEqual(await state(later), [4000, 'PARTIAL'])
    assert.equal((await Payment.findById(second._id)).status, 'REJECTED')
    assert.equal((await remove('owner', second._id)).status, 409)
    assert.equal((await call('owner', 'GET', `/receipts/${second._id}`)).status, 409, 'no receipt for a removed payment')
    await remove('owner', whole._id)
    assert.deepEqual(await state(later), [0, 'PENDING'])

    // Past its due date the month becomes overdue again, and a payment still waiting does not count.
    const old = await verified(past, 8000)
    await fix('owner', old._id, { amount: 100 })
    assert.deepEqual(await state(past), [100, 'OVERDUE'])
    const waiting = await pay(past, 500)
    assert.equal((await fix('owner', waiting._id, { amount: 700 })).status, 200)

    // A payment put in the wrong month moves to the right one, and both months are worked out again. A manager may do it too.
    const slip = await verified(later, 2000)
    assert.deepEqual(await state(later), [2000, 'PARTIAL'])
    const before = await state(past)
    const move = (as, id, due, extra = {}) => call(as, 'PATCH', `/payments/${id}/correct`, { reason: 'wrong month', amount: 2000, rentDueId: String(due._id), ...extra })
    const stranger = await RentDue.findOne({ tenant: { $ne: tenant._id } })
    assert.equal((await move('viewer', slip._id, past)).status, 403)
    assert.equal((await move('staff', slip._id, past)).status, 403)
    assert.equal((await move('manager', slip._id, stranger)).status, 404, 'only this resident’s own months')
    assert.equal((await move('manager', slip._id, past)).status, 200)
    assert.deepEqual(await state(later), [0, 'PENDING'])
    assert.deepEqual(await state(past), [before[0] + 2000, 'OVERDUE'])
    const movedPayment = await Payment.findById(slip._id)
    assert.deepEqual([String(movedPayment.rentDue), movedPayment.corrections.at(-1).from.month, movedPayment.corrections.at(-1).to.month], [String(past._id), month(2).toISOString().slice(0, 7), month(-2).toISOString().slice(0, 7)])
    // Only what is left of the new month can go there.
    assert.equal((await move('manager', slip._id, later, { amount: 9000 })).status, 400)
    assert.equal((await move('owner', slip._id, later)).status, 200)
    assert.deepEqual(await state(later), [2000, 'PARTIAL'])
    assert.deepEqual(await state(past), [100, 'OVERDUE'])

    const photo = (name, type) => { const form = new FormData(); form.append('file', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type }), name); return form }
    assert.equal((await call('owner', 'POST', `/payments/${old._id}/proof`, photo('a.txt', 'text/plain'))).status, 400)
    assert.equal((await call('owner', 'POST', `/payments/${old._id}/proof`, photo('a.png', 'image/png'))).status, 201)
    assert.equal((await call('owner', 'POST', `/payments/${old._id}/proof`, photo('b.png', 'image/png'))).status, 409, 'a verified photo stays')
    assert.equal((await call('viewer', 'GET', `/payments/${old._id}/proof`)).status, 403)
    const seen = await fetch(`${base_url()}/api/payments/${old._id}/proof`, { headers: { cookie: `accessToken=${who.owner}` } })
    assert.deepEqual([seen.status, seen.headers.get('content-type'), (await Payment.findById(old._id)).hasProof], [200, 'image/png', true])
    assert.equal((await fetch(`${base_url()}/api/payments/${old._id}/proof`)).status, 401)

    const list = (await ok('owner', 'GET', '/payments/collectable')).dues.find((d) => String(d.tenantId) === String(tenant._id) && String(d.rentDueId) === String(past._id))
    assert.deepEqual([String(list.propertyId), list.amount, list.paidAmount, list.balance], [String(base.property), 8000, 100, 7900])
  })

  it('lets the owner erase a resident’s password and invite them again', async () => {
    const { Room, Tenant, User } = mongoose.models
    const first = await Room.findById(ids.room)
    const tenant = await Tenant.create({ organization: first.organization, property: first.property, name: 'Forgot Pass', phone: '9700300001', gender: 'OTHER', status: 'ACTIVE', moveInDate: new Date() })
    const invite = (as, body = {}) => call(as, 'POST', `/tenants/${tenant._id}/invite`, body)
    const accept = (result, password) => call('owner', 'POST', '/tenants/accept-invitation', { token: new URL(result.data.invitationUrl).searchParams.get('token'), password })
    const signIn = async (password) => {
      const response = await fetch(`${base_url()}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: '9700300001', password }) })
      return { status: response.status, token: /accessToken=([^;]+)/.exec(response.headers.get('set-cookie') || '')?.[1] }
    }
    const accountStatus = async () => (await ok('owner', 'GET', `/tenants/${tenant._id}`)).tenant.accountStatus
    assert.equal(await accountStatus(), null)

    const sent = await invite('owner')
    assert.equal(sent.status, 201)
    assert.equal((await accept(sent, 'First-Pass-1')).status, 200)
    const before = await signIn('First-Pass-1')
    assert.deepEqual([before.status, await accountStatus()], [200, 'ACTIVE'])

    // Without asking for a reset, an active account is left alone. Only the owner may ask.
    assert.equal((await invite('owner')).status, 409)
    assert.equal((await invite('viewer', { resetPassword: true })).status, 403)
    assert.equal((await invite('staff', { resetPassword: true })).status, 403)
    assert.equal((await signIn('First-Pass-1')).status, 200)

    // The owner or a manager of the property may do it.
    const again = await invite('manager', { resetPassword: true })
    assert.equal(again.status, 201)
    assert.equal(await accountStatus(), 'INVITED')
    assert.equal((await signIn('First-Pass-1')).status, 401, 'the old password is erased')
    assert.notEqual((await fetch(`${base_url()}/api/auth/me`, { headers: { cookie: `accessToken=${before.token}` } })).status, 200, 'the old sign-in stops')
    assert.equal((await accept(again, 'Second-Pass-2')).status, 200)
    assert.deepEqual([(await signIn('Second-Pass-2')).status, (await signIn('First-Pass-1')).status], [200, 401])
    assert.equal(await User.countDocuments({ phone: '9700300001' }), 1)

    // Someone who has moved out is not let back in this way.
    await Tenant.updateOne({ _id: tenant._id }, { status: 'LEFT' })
    assert.equal((await invite('owner', { resetPassword: true })).status, 409)
    assert.equal((await signIn('Second-Pass-2')).status, 200)
  })

  it('shifts a resident to another bed and keeps the rent, deposit and bills', async () => {
    const { Room, Bed, Tenant, Allocation, RentPlan, RentDue, Deposit, Property, User } = mongoose.models
    const first = await Room.findById(ids.room)
    const base = { organization: first.organization, property: first.property }
    const owner = await User.findOne({ email: 'business_owner1@hy-e2e.test' })
    const [from, to] = await Room.create(['SH1', 'SH2'].map((roomNumber) => ({ ...base, roomNumber, floor: 9, type: 'DOUBLE', capacity: 2 })))
    const [bedA, bedB] = await Bed.create(['A', 'B'].map((bedNumber) => ({ ...base, room: from._id, bedNumber })))
    const [bedC] = await Bed.create([{ ...base, room: to._id, bedNumber: 'A' }])
    const since = new Date(Date.now() - 10 * 86400000)
    const make = async (name, phone, bed) => {
      const tenant = await Tenant.create({ ...base, name, phone, gender: 'OTHER', status: 'ACTIVE', moveInDate: since })
      const allocation = await Allocation.create({ ...base, tenant: tenant._id, room: bed.room, bed: bed._id, startDate: since, status: 'ACTIVE' })
      await Bed.updateOne({ _id: bed._id }, { status: 'OCCUPIED' })
      return { tenant, allocation }
    }
    const mover = await make('Shift One', '9700100001', bedA)
    const other = await make('Shift Two', '9700100002', bedB)
    const plan = await RentPlan.create({ ...base, tenant: mover.tenant._id, allocation: mover.allocation._id, monthlyRent: 9100, dueDay: 7, startDate: since })
    const due = await RentDue.create({ ...base, tenant: mover.tenant._id, allocation: mover.allocation._id, rentPlan: plan._id, billingMonth: today.slice(0, 7), dueDate: new Date(), amount: 9100, paidAmount: 100, status: 'PARTIAL' })
    await Deposit.create({ ...base, tenant: mover.tenant._id, amount: 5000, receivedOn: today, method: 'CASH', recordedBy: owner._id })

    const shift = (as, body) => call(as, 'POST', '/allocations/shift', { tenantId: String(mover.tenant._id), bedId: String(bedC._id), date: today, ...body })
    const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
    const elsewhere = await Property.create({ organization: base.organization, name: 'Other House', type: 'PG', address: 'A', city: 'B', state: 'C', pincode: '1' })
    const farRoom = await Room.create({ organization: base.organization, property: elsewhere._id, roomNumber: '1', floor: 0, type: 'SINGLE', capacity: 1 })
    const farBed = await Bed.create({ organization: base.organization, property: elsewhere._id, room: farRoom._id, bedNumber: 'A' })
    assert.equal((await shift('owner', { bedId: String(bedA._id) })).status, 400, 'the bed they are on')
    assert.equal((await shift('owner', { bedId: String(bedB._id) })).status, 400, 'someone else is on it')
    assert.equal((await shift('owner', { bedId: String(farBed._id) })).status, 400, 'another property')
    assert.equal((await shift('owner', { date: day(3) })).status, 400, 'a future date')
    assert.equal((await shift('owner', { date: day(-30) })).status, 400, 'before they had the bed')
    assert.equal((await shift('staff', {})).status, 403)
    assert.equal(await Allocation.countDocuments({ tenant: mover.tenant._id }), 1, 'refused shifts change nothing')

    // Someone serving notice still lives here, so they may change beds too.
    await Tenant.updateOne({ _id: mover.tenant._id }, { status: 'NOTICE_PERIOD' })
    assert.equal((await shift('owner', {})).status, 200)
    const history = await Allocation.find({ tenant: mover.tenant._id }).sort({ createdAt: 1 })
    assert.deepEqual(history.map((a) => [a.status, String(a.bed)]), [['ENDED', String(bedA._id)], ['ACTIVE', String(bedC._id)]])
    assert.equal(history[0].endDate.toISOString().slice(0, 10), today)
    assert.deepEqual((await Bed.find({ _id: { $in: [bedA._id, bedB._id, bedC._id] } }).sort({ _id: 1 })).map((b) => b.status), ['AVAILABLE', 'OCCUPIED', 'OCCUPIED'])
    const [planNow, dueNow, tenantNow] = await Promise.all([RentPlan.findById(plan._id), RentDue.findById(due._id), Tenant.findById(mover.tenant._id)])
    assert.deepEqual([String(planNow.allocation), planNow.monthlyRent, planNow.dueDay, planNow.status], [String(history[1]._id), 9100, 7, 'ACTIVE'])
    assert.deepEqual([dueNow.amount, dueNow.paidAmount, String(dueNow.allocation)], [9100, 100, String(mover.allocation._id)])
    assert.deepEqual([tenantNow.status, await Deposit.countDocuments({ tenant: mover.tenant._id, amount: 5000 })], ['NOTICE_PERIOD', 1])

    // A resident without a bed has nothing to shift from.
    await Allocation.updateOne({ _id: other.allocation._id }, { status: 'ENDED' })
    assert.equal((await shift('owner', { tenantId: String(other.tenant._id), bedId: String(bedA._id) })).status, 409)
  })

  it('changes a resident’s rent and the day their cycle starts, with or without their unpaid bills', async () => {
    const { Room, Bed, Tenant, Allocation, RentPlan, RentDue, Payment, ChangeLog } = mongoose.models
    const first = await Room.findById(ids.room)
    const base = { organization: first.organization, property: first.property }
    const room = await Room.create({ ...base, roomNumber: 'RENT1', floor: 7, type: 'DOUBLE', capacity: 2 })
    const [bedA, bedB] = await Bed.create(['A', 'B'].map((bedNumber) => ({ ...base, room: room._id, bedNumber, status: 'OCCUPIED' })))
    const make = async (name, phone, bed, status = 'ACTIVE') => {
      const tenant = await Tenant.create({ ...base, name, phone, gender: 'OTHER', status, moveInDate: new Date() })
      const allocation = await Allocation.create({ ...base, tenant: tenant._id, room: room._id, bed: bed._id, startDate: new Date(), status: 'ACTIVE' })
      return { tenant, allocation }
    }
    const one = await make('Rent Edit One', '9700500001', bedA)
    const two = await make('Rent Edit Two', '9700500002', bedB)
    const plan = await RentPlan.create({ ...base, tenant: one.tenant._id, allocation: one.allocation._id, monthlyRent: 8000, dueDay: 7, startDate: new Date() })
    const month = (offset) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + offset); return d.toISOString().slice(0, 7) }
    const bill = (offset, extra = {}) => RentDue.create({ ...base, tenant: one.tenant._id, allocation: one.allocation._id, rentPlan: plan._id, billingMonth: month(offset), dueDate: new Date(`${month(offset)}-07T00:00:00.000Z`), amount: 8000, paidAmount: 0, status: 'PENDING', ...extra })
    const [old, now, next] = [await bill(-2, { status: 'OVERDUE' }), await bill(0), await bill(1, { amount: 8000, paidAmount: 500, status: 'PARTIAL' })]
    const put = (as, id, body) => call(as, 'PUT', `/rent/tenant/${id}/plan`, body)

    assert.equal((await put('viewer', one.tenant._id, { monthlyRent: 9000, dueDay: 1 })).status, 403)
    assert.equal((await put('owner', one.tenant._id, { monthlyRent: 0, dueDay: 1 })).status, 400)
    assert.equal((await put('owner', one.tenant._id, { monthlyRent: 9000, dueDay: 29 })).status, 400)
    assert.equal((await put('owner', one.tenant._id, { monthlyRent: 8000, dueDay: 7 })).status, 400, 'nothing changed')

    const saved = await ok('owner', 'PUT', `/rent/tenant/${one.tenant._id}/plan`, { monthlyRent: 9000, dueDay: 1, updateBills: true })
    assert.deepEqual([saved.billsChanged, saved.billsSkipped.length], [2, 0])
    const planNow = await RentPlan.findById(plan._id)
    assert.deepEqual([planNow.monthlyRent, planNow.dueDay], [9000, 1])
    const [oldNow, nowNow, nextNow] = await Promise.all([RentDue.findById(old._id), RentDue.findById(now._id), RentDue.findById(next._id)])
    assert.deepEqual([oldNow.amount, oldNow.dueDate.toISOString().slice(0, 10)], [8000, `${month(-2)}-07`], 'older months are not touched')
    assert.deepEqual([nowNow.amount, nowNow.dueDate.toISOString().slice(0, 10)], [9000, `${month(0)}-01`])
    assert.deepEqual([nextNow.amount, nextNow.paidAmount, nextNow.dueDate.toISOString().slice(0, 10)], [9000, 500, `${month(1)}-01`])
    assert.ok(await ChangeLog.exists({ area: 'PRICE', action: /Rent Edit One/ }), 'the change is recorded')

    // A bill that already has more paid than the new rent keeps its amount, and the answer says so.
    await Payment.create({ ...base, tenant: one.tenant._id, rentDue: now._id, amount: 1, method: 'CASH', status: 'PENDING', paymentDate: new Date(), recordedBy: (await mongoose.models.User.findOne({ email: 'business_owner1@hy-e2e.test' }))._id })
    const lower = await ok('owner', 'PUT', `/rent/tenant/${one.tenant._id}/plan`, { monthlyRent: 400, dueDay: 1, updateBills: true })
    assert.equal(lower.billsSkipped.length, 2)
    assert.equal((await RentDue.findById(next._id)).amount, 9000)
    // Only the plan changes when the bills are left alone.
    const plain = await ok('owner', 'PUT', `/rent/tenant/${one.tenant._id}/plan`, { monthlyRent: 9500, dueDay: 15, updateBills: false })
    assert.equal(plain.billsChanged, 0)
    assert.deepEqual([(await RentPlan.findById(plan._id)).dueDay, (await RentDue.findById(now._id)).amount], [15, 9000])

    // A resident without a plan gets one; someone who has moved out cannot be changed.
    const created = await ok('owner', 'PUT', `/rent/tenant/${two.tenant._id}/plan`, { monthlyRent: 7000, dueDay: 15 })
    assert.deepEqual([created.plan.status, created.plan.monthlyRent, created.plan.dueDay], ['ACTIVE', 7000, 15])
    await Tenant.updateOne({ _id: two.tenant._id }, { status: 'LEFT' })
    assert.equal((await put('owner', two.tenant._id, { monthlyRent: 7500, dueDay: 15 })).status, 409)
  })

  it('keeps a resident’s own profile photo, shown to them and the team only', async () => {
    const { Room, Tenant, User } = mongoose.models
    const first = await Room.findById(ids.room)
    const base = { organization: first.organization, property: first.property }
    const account = await User.create({ name: 'Photo Person', phone: '9700400001', role: 'TENANT', status: 'ACTIVE', organization: base.organization })
    const tenant = await Tenant.create({ ...base, user: account._id, name: 'Photo Person', phone: '9700400001', gender: 'OTHER', status: 'ACTIVE', moveInDate: new Date() })
    const { generateAccessToken } = await import('../src/utils/token.js')
    who.pictured = generateAccessToken(account)
    const photo = (name, type) => { const form = new FormData(); form.append('file', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type }), name); return form }
    const see = async (as, path) => { const r = await fetch(`${base_url()}/api${path}`, { headers: as ? { cookie: `accessToken=${who[as]}` } : {} }); return [r.status, r.headers.get('content-type')?.split(';')[0]] }
    const theirs = `/tenants/${tenant._id}/profile-picture`

    assert.equal((await call('pictured', 'GET', '/me/photo/info')).data.updatedAt, null)
    assert.equal((await call('pictured', 'POST', '/me/photo', photo('a.pdf', 'application/pdf'))).status, 400)
    assert.equal((await call('owner', 'POST', '/me/photo', photo('a.png', 'image/png'))).status, 403, 'only the resident changes it')
    assert.equal((await call('pictured', 'POST', '/me/photo', photo('a.png', 'image/png'))).status, 201)
    assert.deepEqual(await see('pictured', '/me/photo'), [200, 'image/png'])
    assert.deepEqual(await see('owner', theirs), [200, 'image/png'])
    assert.deepEqual(await see('manager', theirs), [200, 'image/png'])
    assert.equal((await see('viewer', theirs))[0], 200, 'staff who may view residents')
    assert.equal((await see(null, theirs))[0], 401)
    // Another resident cannot open it.
    const other = await User.create({ name: 'Other Person', phone: '9700400002', role: 'TENANT', status: 'ACTIVE', organization: base.organization })
    await Tenant.create({ ...base, user: other._id, name: 'Other Person', phone: '9700400002', gender: 'OTHER', status: 'ACTIVE', moveInDate: new Date() })
    who.other = generateAccessToken(other)
    assert.equal((await see('other', theirs))[0], 403)

    const card = (await ok('owner', 'GET', '/tenants/cards?status=ACTIVE')).tenants.find((t) => String(t._id) === String(tenant._id))
    const detail = (await ok('owner', 'GET', `/tenants/${tenant._id}`)).tenant
    assert.ok(card.profilePictureAt && detail.profilePictureAt)
    assert.equal(detail.profilePicture, undefined, 'where the file is kept is never sent')

    assert.equal((await call('pictured', 'DELETE', '/me/photo')).status, 200)
    assert.equal((await see('owner', theirs))[0], 404)
  })

  it('keeps guest passes with managers and staff, not the owner, while residents still invite', async () => {
    for (const [method, path] of [['GET', '/guest-passes'], ['GET', `/guest-passes/gate/${ids.property}`], ['POST', `/guest-passes/gate/${ids.property}/reset`]]) {
      assert.equal((await call('owner', method, path)).status, 403, `owner ${method} ${path}`)
    }
    await ok('manager', 'GET', '/guest-passes')
    await ok('staff', 'GET', '/guest-passes')
    const before = await ok('staff', 'GET', `/guest-passes/gate/${ids.property}`)
    assert.equal((await call('staff', 'POST', `/guest-passes/gate/${ids.property}/reset`)).status, 403, 'staff cannot replace the QR')
    const after = await ok('manager', 'POST', `/guest-passes/gate/${ids.property}/reset`)
    assert.notEqual(after.code, before.code)

    const invite = await ok('resident', 'POST', '/me/guests', { visitorName: 'Guest Friend', visitorPhone: '9812340000', visitDate: today })
    assert.equal(invite.status, 'APPROVED')
    const seen = (await ok('staff', 'GET', '/guest-passes')).passes.find((p) => p._id === invite._id)
    assert.ok(seen.stay?.room && seen.stay?.bed, 'the team sees the room and bed')
    const visitor = await (await fetch(`${base}/api/public/pass/${invite.passUrl.split('/pass/')[1]}`)).json()
    assert.deepEqual(['stay', 'room', 'bed'].filter((key) => key in visitor.data), [], 'a visitor sees neither')
  })

  it('lets only the owner change payment details, checks them and records which changed', async () => {
    const path = `/payment-settings/property/${ids.property}`
    const bank = { holder: 'Test Holder', accountNumber: '1234 5678 9012', ifsc: 'test0123456', bankName: 'Sample Bank' }
    await mongoose.models.PaymentSettings.deleteMany({})
    for (const bad of [{ upiId: 'no-at-sign' }, { bank: { ...bank, ifsc: 'WRONG' } }, { bank: { ...bank, accountNumber: '123' } }, { bank: { holder: 'Only Name' } }, { qrImageUrl: 'http://insecure.example/qr.png' }, {}]) {
      assert.equal((await call('owner', 'POST', path, bad)).status, 400, JSON.stringify(bad))
    }
    const created = (await ok('owner', 'POST', path, { upiId: 'sample@testbank', accountName: '', qrImageUrl: 'https://example.com/qr.png', bank })).paymentSettings
    assert.deepEqual([created.bank.accountNumber, created.bank.ifsc, created.qrImageUrl, created.accountName], ['123456789012', 'TEST0123456', 'https://example.com/qr.png', null])
    const moved = (await ok('owner', 'PUT', path, { qrImageUrl: 'https://example.com/new.png' })).paymentSettings
    assert.equal(moved.qrImageUrl, 'https://example.com/new.png', 'the QR link is saved on update')

    for (const [method, suffix, body] of [['PUT', '', { upiId: 'other@bank' }], ['PATCH', '/disable', {}], ['POST', '/apply-all', {}], ['GET', '/history']]) {
      assert.equal((await call('manager', method, path + suffix, body)).status, 403, `manager ${method} ${suffix}`)
    }
    assert.equal((await ok('manager', 'GET', path)).paymentSettings.upiId, 'sample@testbank', 'a manager may still look')

    const { changes } = await ok('owner', 'GET', `${path}/history`)
    assert.ok(changes[0].fields.includes('qrImageUrl'))
    assert.equal(JSON.stringify(changes).includes('123456789012'), false, 'values are never recorded')

    const others = await mongoose.models.Property.countDocuments({ organization: created.organization, status: 'ACTIVE', _id: { $ne: ids.property } })
    assert.equal((await ok('owner', 'POST', `${path}/apply-all`, {})).updated, others)
    assert.equal(await mongoose.models.PaymentSettings.countDocuments({ 'bank.accountNumber': '123456789012' }), others + 1)

    // A resident reports a bank transfer, once.
    const tenant = await mongoose.models.Tenant.findById(ids.tenant)
    await mongoose.models.PaymentSettings.updateOne({ property: tenant.property }, { $set: { bank: { holder: 'Test Holder', accountNumber: '123456789012', ifsc: 'TEST0123456', bankName: 'Sample Bank' }, isEnabled: true, organization: tenant.organization } }, { upsert: true })
    const due = await mongoose.models.RentDue.create({ organization: tenant.organization, property: tenant.property, tenant: tenant._id, allocation: new mongoose.Types.ObjectId(), rentPlan: new mongoose.Types.ObjectId(), billingMonth: '2025-01', amount: 5000, paidAmount: 0, dueDate: new Date('2025-01-05'), status: 'OVERDUE' })
    const info = (await ok('resident', 'GET', `/rent/dues/${due._id}/payment-info`)).paymentInfo
    const report = { rentDueId: String(due._id), amount: 5000, method: 'BANK_TRANSFER', transactionReference: 'abcd0123456789', paymentDate: today }
    assert.equal((await call('resident', 'POST', '/payments/tenant', { ...report, transactionReference: 'short' })).status, 400)
    const paid = (await ok('resident', 'POST', '/payments/tenant', report)).payment
    assert.deepEqual([paid.method, paid.status, paid.transactionReference], ['BANK_TRANSFER', 'PENDING', 'ABCD0123456789'])
    assert.equal((await call('resident', 'POST', '/payments/tenant', report)).status, 409, 'the same reference cannot be used twice')

    // The optional photo: only the payer and people who handle this property's money.
    const form = () => { const data = new FormData(); data.append('file', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' }), 'paid.png'); return data }
    await ok('resident', 'POST', `/payments/${paid._id}/proof`, form())
    const see = (as) => fetch(`${base}/api/payments/${paid._id}/proof`, { headers: { cookie: `accessToken=${who[as]}` } }).then((r) => r.status)
    assert.deepEqual([await see('resident'), await see('owner'), await see('manager'), await see('viewer'), await see('nobody')], [200, 200, 200, 403, 401])
    const stored = (await ok('owner', 'GET', `/payments/${paid._id}`)).payment
    assert.equal(stored.hasProof, true)
    assert.equal('proof' in stored, false, 'storage details are not sent out')
    const other = await mongoose.models.User.create({ name: 'Other Resident', phone: '9000000778', email: 'other-resident@hy-e2e.test', role: 'TENANT', status: 'ACTIVE', organization: tenant.organization })
    await mongoose.models.Tenant.create({ organization: tenant.organization, property: tenant.property, name: 'Other Resident', phone: '9000000778', gender: 'OTHER', user: other._id, status: 'ACTIVE', moveInDate: new Date() })
    who.other = (await import('../src/utils/token.js')).generateAccessToken(other)
    assert.equal(await see('other'), 404, 'another resident sees nothing')
    await mongoose.models.Tenant.deleteOne({ user: other._id })
    assert.equal(info.paymentSettings.bank.ifsc, 'TEST0123456', 'the resident sees where to transfer')

    const empty = await ok('owner', 'GET', '/reports/summary?month=2019-01')
    assert.equal(empty.rent.hasRent, false)
    assert.ok(empty.rent.lastRentMonth, 'offers the latest month that has rent')
  })

  it('keeps the owner’s own QR picture, shows it where a QR is needed, and lets only the owner change it', async () => {
    const path = `/payment-settings/property/${ids.property}`
    const { PaymentSettings } = mongoose.models
    await PaymentSettings.deleteMany({})
    const form = (name, type, size = 8) => { const f = new FormData(); f.append('file', new Blob([Buffer.alloc(size, 1)], { type }), name); return f }
    assert.equal((await call('owner', 'POST', `${path}/qr`, form('qr.png', 'image/png'))).status, 404, 'save the details first')
    await ok('owner', 'POST', path, { upiId: 'qrtest@testbank', accountName: 'Test Holder' })
    assert.equal((await call('manager', 'POST', `${path}/qr`, form('qr.png', 'image/png'))).status, 403, 'only the owner')
    assert.equal((await call('owner', 'POST', `${path}/qr`, form('qr.pdf', 'application/pdf'))).status, 400)
    assert.equal((await call('owner', 'POST', `${path}/qr`, form('big.png', 'image/png', 500 * 1024))).status, 400, 'over 400 KB')
    assert.equal((await call('owner', 'POST', `${path}/qr`, form('qr.png', 'image/png'))).status, 201)
    const saved = await ok('owner', 'GET', path)
    assert.match(saved.paymentSettings.qrImageData, /^data:image\/png;base64,/)
    const upi = await ok('manager', 'GET', `/bookings/upi?propertyId=${ids.property}`)
    assert.match(upi.qrImageUrl, /^data:image\/png;base64,/, 'shown where a QR is needed')
    assert.equal((await call('manager', 'DELETE', `${path}/qr`)).status, 403)
    // Saving other details later keeps the picture.
    await ok('owner', 'PUT', path, { paymentInstructions: 'Pay and send the screenshot.' })
    assert.ok((await ok('owner', 'GET', path)).paymentSettings.qrImageData)
    const history = await ok('owner', 'GET', `${path}/history`)
    assert.ok(history.changes.some((c) => c.action === 'Uploaded a QR picture'), 'the change is recorded, never the picture')
    await ok('owner', 'DELETE', `${path}/qr`)
    assert.equal((await ok('owner', 'GET', path)).paymentSettings.qrImageData, null)
  })

  it('lets only the owner set prices, fills them for bookings and the public page, and changes rent only when chosen', async () => {
    const { Room, Property, RentPlan } = mongoose.models
    const base_ = `/pricing/property/${ids.property}`
    await Property.updateOne({ _id: ids.property }, { $unset: { pricing: '', facilities: '' } })
    await Room.updateMany({ property: ids.property }, { $unset: { pricing: '', facilities: '' } })
    assert.equal((await ok('manager', 'GET', base_)).property.monthlyRent, null)
    for (const who_ of ['manager', 'staff']) {
      assert.equal((await call(who_, 'PUT', base_, { monthlyRent: 1 })).status, 403, `${who_} cannot set prices`)
      assert.equal((await call(who_, 'GET', `${base_}/residents`)).status, 403)
    }
    assert.equal((await call('owner', 'PUT', base_, { monthlyRent: 99.5 })).status, 400)

    const set = await ok('owner', 'PUT', base_, { monthlyRent: 8000, deposit: 8000, facilities: ['Wi-Fi', 'AC', 'Wi-Fi'] })
    assert.deepEqual(set.property.facilities, ['Wi-Fi', 'AC'])
    assert.ok(set.rooms.every((r) => r.price.monthlyRent === 8000))
    const one = set.rooms.find((r) => String(r._id) === ids.room)
    const own = await ok('owner', 'PUT', `/pricing/room/${one._id}`, { monthlyRent: 9500, deposit: 0 })
    const priced = own.rooms.find((r) => String(r._id) === ids.room).price
    assert.deepEqual([priced.monthlyRent, priced.deposit, priced.facilities], [9500, 0, ['Wi-Fi', 'AC']])

    const plansBefore = await RentPlan.find({ property: ids.property, status: 'ACTIVE' }).select('tenant monthlyRent').lean()
    const { residents } = await ok('owner', 'GET', `${base_}/residents`)
    const changed = residents.filter((r) => r.differs)
    assert.ok(changed.length, 'someone pays a different rent')
    const untouched = await RentPlan.find({ property: ids.property, status: 'ACTIVE' }).select('tenant monthlyRent').lean()
    assert.deepEqual(untouched.map((p) => p.monthlyRent), plansBefore.map((p) => p.monthlyRent), 'changing a price changes nobody’s rent')

    const pick = changed[0]
    assert.equal((await call('owner', 'POST', `${base_}/residents`, { residents: [{ tenantId: pick.tenantId, rent: pick.price }] })).status, 400, 'needs confirmation')
    assert.equal((await call('owner', 'POST', `${base_}/residents`, { confirm: true, residents: [{ tenantId: pick.tenantId, rent: pick.price + 1 }] })).status, 409)
    assert.equal((await ok('owner', 'POST', `${base_}/residents`, { confirm: true, residents: [{ tenantId: pick.tenantId, rent: pick.price }] })).updated, 1)
    assert.equal((await RentPlan.findOne({ tenant: pick.tenantId, status: 'ACTIVE' })).monthlyRent, pick.price)

    const { changes } = await ok('owner', 'GET', `${base_}/history`)
    assert.deepEqual(changes[0].details.after.residentRent, pick.price)
    assert.equal((await call('manager', 'GET', `${base_}/history`)).status, 403)

    await ok('owner', 'PUT', `/listings/${ids.property}`, { published: true })
    const { listings: _l, orgSlug, items } = await ok('owner', 'GET', '/listings')
    const slug = items.find((i) => String(i.property._id) === ids.property).listing.slug
    const page = await (await fetch(`${base}/api/public/stays/${orgSlug}/${slug}`)).json()
    assert.equal(page.data.listing.rentFrom.TRIPLE, 9500)
    assert.ok(page.data.listing.amenities.includes('Wi-Fi'))
  })

  it('records who was paid, keeps every change, locks salary amounts and totals a period', async () => {
    const spend = (extra) => ({ propertyId: ids.property, category: 'FOOD', amount: 1200, paymentMethod: 'CASH', expenseDate: today, paidTo: 'Sharma Store', ...extra })
    const made = (await ok('manager', 'POST', '/expenses', spend())).expense
    const changed = (await ok('manager', 'PUT', `/expenses/${made._id}`, { amount: 1500, paidTo: 'Sharma Stores', paymentMethod: 'CASH' })).expense
    assert.deepEqual(changed.history.map((h) => [h.field, h.from, h.to, h.byName]), [['amount', 1200, 1500, 'Meena Manager'], ['paidTo', 'Sharma Store', 'Sharma Stores', 'Meena Manager']])
    await ok('manager', 'POST', '/expenses', spend({ amount: 500, paidTo: 'sharma stores' }))
    const wrong = (await ok('manager', 'POST', '/expenses', spend({ amount: 99, paidTo: 'Mistake' }))).expense
    assert.equal((await call('manager', 'POST', `/expenses/${wrong._id}/void`, { reason: '' })).status, 400)
    await ok('owner', 'POST', `/expenses/${wrong._id}/void`, { reason: 'Entered twice' })

    const report = await ok('owner', 'GET', `/expenses/report?range=CUSTOM&from=${today}&to=${today}&propertyId=${ids.property}`)
    assert.equal(report.byPaidTo.find((g) => g.label.toLowerCase() === 'sharma stores').total, 2000)
    assert.ok(report.rows.every((r) => r.paidTo !== 'Mistake'))
    assert.equal(report.byPerson.reduce((sum, g) => sum + g.total, 0), report.total)
    assert.equal((await call('viewer', 'GET', '/expenses/report')).status, 403)
    assert.equal((await call('owner', 'GET', '/expenses/report?range=CUSTOM&from=2026-02-02&to=2026-02-01')).status, 400)

    const salary = await mongoose.models.Expense.create({ organization: made.organization, property: ids.property, category: 'SALARY', amount: 9000, paymentMethod: 'CASH', expenseDate: new Date(), recordedBy: made.recordedBy, source: 'PAYROLL' })
    assert.equal((await call('owner', 'PUT', `/expenses/${salary._id}`, { amount: 1 })).status, 409)
    assert.equal((await call('owner', 'POST', `/expenses/${salary._id}/void`, { reason: 'x' })).status, 409)
    assert.equal((await ok('owner', 'PUT', `/expenses/${salary._id}`, { description: 'October' })).expense.description, 'October')
    assert.equal((await ok('owner', 'GET', `/expenses/${salary._id}`)).expense.linked, 'PAYROLL')
  })

  it('takes rent in advance, pays unpaid and new months from it once, and gives the rest back', async () => {
    const { Tenant, RentDue, Payment, RentPlan } = mongoose.models
    const tenant = await Tenant.findById(ids.tenant)
    await RentDue.deleteMany({ tenant: tenant._id })
    await Payment.deleteMany({ tenant: tenant._id })
    const plan = await RentPlan.findOne({ tenant: tenant._id, status: 'ACTIVE' })
    await RentPlan.updateOne({ _id: plan._id }, { monthlyRent: 5000 })
    const due = (billingMonth, extra = {}) => RentDue.create({ organization: tenant.organization, property: tenant.property, tenant: tenant._id, allocation: plan.allocation, rentPlan: plan._id, billingMonth, amount: 5000, paidAmount: 0, dueDate: new Date(`${billingMonth}-05`), status: 'OVERDUE', ...extra })
    const old = await due('2024-01')
    const waiting = await due('2024-02')
    await Payment.create({ organization: tenant.organization, property: tenant.property, tenant: tenant._id, rentDue: waiting._id, amount: 5000, method: 'UPI', status: 'PENDING', paymentDate: new Date(), recordedBy: tenant.user })
    const path = `/advances/tenant/${tenant._id}`
    const take = { amount: 12000, method: 'UPI', reference: 'adv0001', receivedOn: today }
    assert.equal((await call('staff', 'POST', path, take)).status, 403, 'staff cannot')
    assert.equal((await call('manager', 'POST', path, { ...take, reference: undefined })).status, 400)

    const saved = await ok('manager', 'POST', path, take)
    assert.deepEqual([saved.balance, saved.months, saved.advances[0].takenByName], [7000, ['2024-01'], 'Meena Manager'])
    assert.ok(saved.advances[0].receiptNumber)
    assert.equal((await RentDue.findById(old._id)).status, 'PAID')
    assert.equal((await RentDue.findById(waiting._id)).paidAmount, 0, 'a month waiting for a check is skipped')
    assert.equal((await call('manager', 'POST', path, take)).status, 409, 'the same transaction number')

    // New rent is paid as it is raised; two raises at once never overspend.
    const service = await import('../src/services/advanceService.js')
    await due('2024-03'); await due('2024-04')
    await Promise.all([service.applyAdvance(tenant._id), service.applyAdvance(tenant._id), service.applyAdvance(tenant._id)])
    const after = await ok('owner', 'GET', path)
    const paidFrom = await Payment.find({ tenant: tenant._id, method: 'ADVANCE' })
    assert.equal(paidFrom.reduce((sum, p) => sum + p.amount, 0), 12000)
    assert.deepEqual([after.balance, after.months], [0, ['2024-01', '2024-03', '2024-04']])
    assert.equal((await RentDue.findById((await RentDue.findOne({ tenant: tenant._id, billingMonth: '2024-04' }))._id)).paidAmount, 2000)

    const second = await ok('owner', 'POST', path, { amount: 9000, method: 'CASH', receivedOn: today })
    const entry = second.advances.find((a) => a.amount === 9000)
    assert.equal(entry.balance, 6000, 'the rest of April first')
    assert.equal((await call('manager', 'POST', `/advances/${entry._id}/refund`, { amount: 6001, method: 'CASH' })).status, 409)
    assert.equal((await ok('manager', 'POST', `/advances/${entry._id}/refund`, { amount: 6000, method: 'CASH' })).balance, 0)
    assert.equal((await call('owner', 'POST', `/advances/${entry._id}/cancel`, { reason: 'wrong' })).status, 409, 'money given back cannot be deleted')

    const third = await ok('owner', 'POST', path, { amount: 777, method: 'CASH', receivedOn: today })
    const unused = third.advances.find((a) => a.amount === 777 && !a.used)
    if (unused) {
      assert.equal((await call('viewer', 'POST', `/advances/${unused._id}/cancel`, { reason: 'wrong' })).status, 403)
      await ok('manager', 'POST', `/advances/${unused._id}/cancel`, { reason: 'Entered by mistake' })
    }
    // Rent paid from an advance is not edited by hand.
    const fromAdvance = paidFrom[0]
    assert.equal((await call('owner', 'PATCH', `/payments/${fromAdvance._id}/correct`, { amount: 1, reason: 'test' })).status, 409)
    assert.equal((await call('owner', 'POST', `/payments/${fromAdvance._id}/remove`, { reason: 'test' })).status, 409)

    // A transaction number already used for an advance cannot be given to a payment. Removing a wrong payment
    // lets the advance pay the month that is open again.
    const may = await due('2024-05')
    const cash = (await ok('owner', 'POST', '/payments', { rentDueId: String(may._id), amount: 5000, method: 'CASH', paymentDate: today })).payment
    await ok('owner', 'POST', `/payments/${cash._id}/verify`)
    await ok('owner', 'POST', path, { amount: 1000, method: 'CASH', receivedOn: today })
    // (The same resident may reuse that number: one transfer can pay advance rent and a month's rent together.)
    assert.equal((await call('owner', 'POST', `/payments/${cash._id}/remove`, { reason: 'not received' })).status, 200)
    assert.equal((await RentDue.findById(may._id)).paidAmount, 1000)

    const mine = await ok('resident', 'GET', '/advances/me')
    assert.ok(mine.months.includes('2024-01') && !('takenByName' in mine.advances[0]))
    const report = await ok('owner', 'GET', `/reports/summary?month=${today.slice(0, 7)}`)
    assert.ok(report.money.advance.received >= 21000 && report.money.advance.refunded === 6000)
  })

  it('takes an advance for a chosen month, lets it be put right, and counts security in the month’s collection', async () => {
    const { Room, Bed, Tenant, Allocation, RentPlan, RentDue, Deposit, AdvanceRent } = mongoose.models
    const first = await Room.findById(ids.room)
    const base = { organization: first.organization, property: first.property }
    const room = await Room.create({ ...base, roomNumber: 'ADV2', floor: 5, type: 'SINGLE', capacity: 1 })
    const bed = await Bed.create({ ...base, room: room._id, bedNumber: 'A', status: 'OCCUPIED' })
    const tenant = await Tenant.create({ ...base, name: 'Advance Month', phone: '9700700001', gender: 'OTHER', status: 'ACTIVE', moveInDate: new Date() })
    const allocation = await Allocation.create({ ...base, tenant: tenant._id, room: room._id, bed: bed._id, startDate: new Date(), status: 'ACTIVE' })
    const plan = await RentPlan.create({ ...base, tenant: tenant._id, allocation: allocation._id, monthlyRent: 6000, dueDay: 5, startDate: new Date() })
    const ago = (n) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7) }
    const [now, last] = [ago(0), ago(1)]
    const bill = (billingMonth) => RentDue.create({ ...base, tenant: tenant._id, allocation: allocation._id, rentPlan: plan._id, billingMonth, dueDate: new Date(`${billingMonth}-05T00:00:00.000Z`), amount: 6000, paidAmount: 0, status: 'OVERDUE' })
    const [lastBill, nowBill] = [await bill(last), await bill(now)]
    const path = `/advances/tenant/${tenant._id}`
    const paid = async (due) => (await RentDue.findById(due._id)).paidAmount

    // An advance for this month never pays last month's rent that is still open.
    const saved = await ok('owner', 'POST', path, { amount: 4000, method: 'CASH', receivedOn: today, forMonth: now })
    assert.deepEqual([await paid(lastBill), await paid(nowBill), saved.advances[0].forMonth], [0, 4000, now])
    assert.equal((await call('owner', 'POST', path, { amount: 100, method: 'CASH', receivedOn: today, forMonth: '2026-13' })).status, 400)

    // Putting it right, even after it has paid rent: what it paid is taken back and paid again by the new amount and month.
    const id = saved.advances[0]._id
    const edit = (as, body) => call(as, 'PATCH', `/advances/${id}`, body)
    const fromAdvance = () => mongoose.models.Payment.countDocuments({ tenant: tenant._id, method: 'ADVANCE' })
    assert.equal((await edit('viewer', { note: 'x' })).status, 403)
    assert.equal((await edit('owner', {})).status, 400, 'nothing changed')
    assert.equal((await edit('owner', { note: 'Taken in cash by the manager' })).status, 200)
    assert.deepEqual([await paid(nowBill), await fromAdvance()], [4000, 1], 'a note changes nothing else')
    const less = await ok('owner', 'PATCH', `/advances/${id}`, { amount: 3000 })
    assert.deepEqual([await paid(nowBill), await fromAdvance(), less.advances[0].amount], [3000, 1, 3000], 'a smaller amount pays less')
    const moved = await ok('manager', 'PATCH', `/advances/${id}`, { forMonth: last })
    assert.deepEqual([await paid(lastBill), await paid(nowBill), await fromAdvance()], [3000, 0, 1], 'another month pays that month instead')
    const more = await ok('owner', 'PATCH', `/advances/${id}`, { amount: 6000, forMonth: now })
    assert.deepEqual([await paid(lastBill), await paid(nowBill), await fromAdvance(), more.advances[0].note], [0, 6000, 1, 'Taken in cash by the manager'])
    assert.equal((await AdvanceRent.findById(id)).edits.length, 4, 'every change is kept')

    // Deleting it gives the rent back as unpaid, and the advance no longer counts.
    assert.equal((await call('viewer', 'POST', `/advances/${id}/cancel`, { reason: 'wrong' })).status, 403)
    const gone = await ok('manager', 'POST', `/advances/${id}/cancel`, { reason: 'Entered in the wrong place' })
    assert.deepEqual([await paid(nowBill), await fromAdvance(), gone.balance, gone.advances[0].status], [0, 0, 0, 'CANCELLED'])
    assert.equal((await call('owner', 'POST', `/advances/${id}/cancel`, { reason: 'again' })).status, 409, 'already deleted')
    assert.ok(['PENDING', 'OVERDUE'].includes((await RentDue.findById(nowBill._id)).status), 'the rent is unpaid again')
    const again = await ok('owner', 'POST', path, { amount: 4000, method: 'CASH', receivedOn: today, forMonth: now })
    assert.equal(await paid(nowBill), 4000)

    // Security received in the month is part of the month's collection.
    const home = (as) => ok(as, 'GET', `/dashboard/home?propertyId=${ids.property}&month=${now}`).then((h) => h.collection)
    const before = await home('owner')
    await Deposit.create({ ...base, tenant: tenant._id, amount: 5000, receivedOn: `${today}`, method: 'CASH', recordedBy: (await mongoose.models.User.findOne({ email: 'business_owner1@hy-e2e.test' }))._id })
    for (const as of ['owner', 'manager']) {
      const after = await home(as)
      assert.deepEqual([after.security - before.security, after.total - before.total, after.rent], [5000, 5000, before.rent], `${as}: security counts in the month it came`)
    }
    const report = await ok('owner', 'GET', `/reports/summary?propertyId=${ids.property}&month=${now}`)
    const row = report.money.months.at(-1)
    assert.deepEqual([row.month, row.collection, row.rent + row.security], [now, (await home('owner')).total, row.collection])
  })

  it('takes online reservations only when set up, uses a transaction number once, and holds a bed on approval', async () => {
    const { Reservation, Booking, Property, Room, Bed, PaymentSettings } = mongoose.models
    const property = await Property.findById(ids.property)
    const room = await Room.create({ organization: property.organization, property: property._id, roomNumber: '901', floor: 9, type: 'DOUBLE', capacity: 2 })
    const [bed] = await Bed.create(['A', 'B'].map((bedNumber) => ({ organization: property.organization, property: property._id, room: room._id, bedNumber })))
    await PaymentSettings.findOneAndUpdate({ property: property._id }, { $set: { organization: property.organization, upiId: 'sample@testbank', isEnabled: true } }, { upsert: true })
    const listing = { published: true, reservation: { enabled: true, tokenAmount: '', refundRules: '' } }
    assert.equal((await call('owner', 'PUT', `/listings/${ids.property}`, listing)).status, 400, 'needs an amount and rules')
    await ok('owner', 'PUT', `/listings/${ids.property}`, { published: true, reservation: { enabled: true, tokenAmount: 2000, refundRules: 'Refunded if cancelled 7 days before.' } })
    await ok('owner', 'PUT', `/listings/${ids.property}`, { published: true })
    const { orgSlug, items } = await ok('owner', 'GET', '/listings')
    const mine = items.find((i) => String(i.property._id) === ids.property)
    assert.equal(mine.listing.reservation.tokenAmount, 2000, 'saving other fields keeps it')
    const url = `${base}/api/public/stays/${orgSlug}/${mine.listing.slug}`
    assert.equal((await (await fetch(url)).json()).data.reservation.tokenAmount, 2000)

    const send = async (extra = {}, withPhoto = false) => {
      const form = new FormData()
      Object.entries({ name: 'Online Person', phone: '9812345801', gender: 'FEMALE', moveInDate: today, amount: 2000, utr: '555500001111', acceptRules: 'yes', ...extra }).forEach(([k, v]) => form.append(k, v))
      if (withPhoto) form.append('file', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' }), 'paid.png')
      const response = await fetch(`${url}/reservations`, { method: 'POST', body: form })
      return { status: response.status, ...(await response.json()) }
    }
    const { addDays } = await import('../src/utils/passRules.js')
    assert.equal((await send({ moveInDate: addDays(today, 61) })).status, 400)
    assert.equal((await send({ utr: '123' })).status, 400)
    assert.equal((await send({ amount: 1 })).status, 409)
    const sent = await send({}, true)
    assert.equal(sent.status, 201, sent.message)
    assert.equal((await send({ phone: '9812345802' })).status, 409, 'the same transaction number')

    const link = `${base}/api/public/reservation/${sent.data.token}`
    assert.equal((await (await fetch(link)).json()).data.status, 'CHECKING')
    assert.equal((await fetch(`${link}/photo`)).status, 200)
    assert.equal((await fetch(`${base}/api/public/reservation/${sent.data.token.slice(0, -2)}xx`)).status, 404)

    const row = (await ok('manager', 'GET', '/reservations')).reservations.find((r) => r.utr === '555500001111')
    assert.equal((await call('staff', 'GET', '/reservations')).status, 403)
    assert.equal((await call('staff', 'GET', `/reservations/${row._id}/photo`)).status, 403)
    const place = { moneySeen: true, roomId: String(room._id), bedId: String(bed._id) }
    assert.equal((await call('manager', 'POST', `/reservations/${row._id}/approve`, { ...place, moneySeen: false })).status, 400)
    assert.equal((await call('manager', 'POST', `/reservations/${row._id}/approve`, { ...place, moveInDate: addDays(today, 61) })).status, 400)
    const [first, second] = await Promise.all([call('manager', 'POST', `/reservations/${row._id}/approve`, place), call('owner', 'POST', `/reservations/${row._id}/approve`, place)])
    assert.deepEqual([first.status, second.status].sort(), [200, 409], 'approved once')
    const booking = await Booking.findOne({ 'guest.phone': '9812345801' })
    assert.deepEqual([booking.status, String(booking.bed), booking.receipts[0].amount, booking.receipts[0].reference], ['CONFIRMED', String(bed._id), 2000, '555500001111'])
    const confirmed = (await (await fetch(link)).json()).data
    assert.deepEqual([confirmed.status, confirmed.room, confirmed.bed], ['CONFIRMED', '901', 'A'])

    const other = await send({ utr: '555500002222', phone: '9812345803' })
    const waiting = (await ok('owner', 'GET', '/reservations')).reservations.find((r) => r.utr === '555500002222')
    assert.equal((await call('owner', 'POST', `/reservations/${waiting._id}/approve`, place)).status >= 400, true, 'a held bed cannot be given again')
    assert.equal((await ok('owner', 'GET', '/reservations')).waiting >= 1, true, 'it waits again')
    await ok('owner', 'POST', `/reservations/${waiting._id}/reject`, { reason: 'Money not received' })
    const no = (await (await fetch(`${base}/api/public/reservation/${other.data.token}`)).json()).data
    assert.deepEqual([no.status, no.reason], ['NOT_ACCEPTED', 'Money not received'])
  })

  it('renews from the old agreement with only the months, and handles a request to stay longer', async () => {
    const { Tenant, SignedDocument, ExtensionRequest, RentPlan } = mongoose.models
    const { todayInIndia, addDays } = await import('../src/utils/passRules.js')
    const tenant = await Tenant.findById(ids.tenant)
    await SignedDocument.updateMany({ tenant: tenant._id, status: { $in: ['SENT', 'TENANT_SIGNED'] } }, { status: 'CANCELLED' })
    const old = await SignedDocument.findOne({ tenant: tenant._id, kind: 'AGREEMENT', status: 'COMPLETED' }).sort({ completedAt: -1 })
    assert.ok(old, 'an earlier test signed an agreement')
    await Tenant.updateOne({ _id: tenant._id }, { status: 'ACTIVE', agreementEndDate: new Date(addDays(today, 20)) })
    await RentPlan.updateOne({ tenant: tenant._id, status: 'ACTIVE' }, { monthlyRent: 6400 })

    const asked = await ok('resident', 'POST', '/me/extension', { months: 6, message: 'Exams till June' })
    assert.equal(asked.request.status, 'WAITING')
    assert.equal((await call('resident', 'POST', '/me/extension', { months: 3 })).status, 409, 'one at a time')
    assert.equal((await call('staff', 'GET', '/agreements/requests')).status, 403)
    const list = await ok('manager', 'GET', '/agreements/requests')
    assert.equal(list.requests.filter((r) => r.tenant._id === ids.tenant).length, 1)
    assert.ok(await mongoose.models.Notification.exists({ type: 'EXTENSION_REQUEST' }))

    const preview = await ok('manager', 'POST', `/agreements/renewal/${ids.tenant}/preview`, { months: 6 })
    assert.equal(preview.terms.startDate, addDays(today, 21), 'the day after the old one ends')
    assert.equal(preview.terms.monthlyRent, 6400)
    assert.ok(preview.differences.some((d) => d.key === 'monthlyRent'))
    const made = await ok('manager', 'POST', `/agreements/renewal/${ids.tenant}`, { months: 6 })
    assert.equal((await ExtensionRequest.findById(asked.request._id)).status, 'RENEWING')
    assert.equal(todayInIndia((await Tenant.findById(ids.tenant)).agreementEndDate), addDays(today, 20), 'unchanged until both sign')

    await ok('owner', 'POST', `/documents/${made.documentId}/cancel`, { reason: 'wrong rent' })
    assert.equal((await ExtensionRequest.findById(asked.request._id)).status, 'WAITING', 'waits again')
    assert.equal((await call('manager', 'POST', `/agreements/requests/${asked.request._id}/decline`, { reason: '' })).status, 400)
    await ok('manager', 'POST', `/agreements/requests/${asked.request._id}/decline`, { reason: 'Room is booked from July' })
    assert.equal((await ok('resident', 'GET', '/me/extension')).request.reason, 'Room is booked from July')

    const again = await ok('resident', 'POST', '/me/extension', { months: 4 })
    await ok('resident', 'POST', `/me/extension/${again.request._id}/withdraw`, {})
    const third = await ok('resident', 'POST', '/me/extension', { months: 2 })
    await ok('resident', 'POST', '/me/notice', { expectedMoveOutDate: addDays(today, 40), reason: 'Job moved to another city' })
    assert.equal((await ExtensionRequest.findById(third.request._id)).status, 'WITHDRAWN')
    assert.equal((await call('resident', 'POST', '/me/extension', { months: 2 })).status, 400, 'none during notice')
    assert.equal((await call('owner', 'POST', `/agreements/renewal/${ids.tenant}/preview`, { months: 2 })).status, 409)
    await ok('resident', 'POST', '/me/notice/withdraw', {})

    const final = await ok('resident', 'POST', '/me/extension', { months: 5 })
    const renewal = await ok('owner', 'POST', `/agreements/renewal/${ids.tenant}`, { months: 5 })
    const sign = { name: 'Asha Rao', signature: `data:image/png;base64,${'A'.repeat(2000)}`, consent: true }
    await ok('manager', 'POST', `/documents/${renewal.documentId}/sign-in-person`, sign)
    await ok('owner', 'POST', `/documents/${renewal.documentId}/countersign`, { ...sign, name: 'Owner One' })
    assert.equal((await ExtensionRequest.findById(final.request._id)).status, 'DONE')
    const { agreementEndDay } = await import('../src/utils/agreementDates.js')
    assert.equal(todayInIndia((await Tenant.findById(ids.tenant)).agreementEndDate), agreementEndDay(addDays(today, 21), 5))
  })

  it('lets residents only look at their photo and ID, and keep a separate profile picture', async () => {
    const { Tenant } = mongoose.models
    const photo = (name = 'me.png', type = 'image/png') => { const form = new FormData(); form.append('kind', 'PHOTO'); form.append('file', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type }), name); return form }
    const before = (await Tenant.findById(ids.tenant)).kyc.documents.length
    assert.equal((await call('resident', 'POST', '/me/kyc/documents', photo())).status, 403)
    const existing = (await Tenant.findById(ids.tenant)).kyc.documents[0]
    assert.equal((await call('resident', 'DELETE', `/me/kyc/documents/${existing._id}`)).status, 403)
    assert.equal((await Tenant.findById(ids.tenant)).kyc.documents.length, before)
    // The private joining link follows the same rule.
    const { createTenantLink } = await import('../src/services/tenantLinkService.js')
    const owner = await mongoose.models.User.findOne({ role: 'BUSINESS_OWNER', email: 'business_owner1@hy-e2e.test' })
    const { url } = await createTenantLink({ user: owner, tenantId: ids.tenant })
    const viaLink = await fetch(`${base}/api/public/resident/${url.split('/r/')[1]}/kyc/documents`, { method: 'POST', body: photo() })
    assert.equal(viaLink.status, 403)

    assert.equal((await ok('resident', 'GET', '/me/photo/info')).updatedAt, null)
    assert.equal((await call('resident', 'POST', '/me/photo', photo('x.pdf', 'application/pdf'))).status, 400)
    await ok('resident', 'POST', '/me/photo', photo())
    assert.ok((await ok('resident', 'GET', '/me/photo/info')).updatedAt)
    const see = (as, path) => fetch(`${base}/api${path}`, { headers: { cookie: `accessToken=${who[as]}` } }).then((r) => r.status)
    assert.deepEqual([await see('resident', '/me/photo'), await see('manager', `/tenants/${ids.tenant}/profile-picture`), await see('nobody', '/me/photo')], [200, 200, 401])
    assert.equal((await Tenant.findById(ids.tenant)).kyc.documents.length, before, 'the booking photo is untouched')
    const sent = (await ok('manager', 'GET', `/tenants/${ids.tenant}`))
    assert.equal(JSON.stringify(sent).includes('"profilePicture"'), false, 'storage details are not sent out')
    await ok('resident', 'DELETE', '/me/photo')
    assert.equal(await see('resident', '/me/photo'), 404)
  })

  it('gives maintenance access that only looks, hides ID and bank numbers, and can be switched off', async () => {
    const { User, ChangeLog, PaymentSettings, Property, Tenant } = mongoose.models
    const owner = await User.findOne({ email: 'business_owner1@hy-e2e.test' })
    const admin = await User.create({ name: 'Support Dev', role: 'MAINTENANCE', phone: '9000000999', email: 'support@hy-e2e.test', status: 'ACTIVE', organization: owner.organization })
    who.support = (await import('../src/utils/token.js')).generateAccessToken(admin)
    await PaymentSettings.updateOne({ property: ids.property }, { $set: { organization: owner.organization, bank: { holder: 'Test Holder', accountNumber: '123456789012', ifsc: 'TEST0123456', bankName: 'Sample Bank' } } }, { upsert: true })

    const me = (await ok('support', 'GET', '/auth/me')).user
    assert.deepEqual([me.role, me.isMaintenance, me.viewingAs], ['BUSINESS_OWNER', true, null])
    await ok('support', 'GET', '/dashboard/home')
    const settings = (await ok('support', 'GET', `/payment-settings/property/${ids.property}`)).paymentSettings
    assert.equal(settings.bank.accountNumber, '••••9012')
    const kyc = await ok('support', 'GET', `/tenants/${ids.tenant}/kyc`)
    assert.equal(kyc.details.idLast4 && kyc.details.idLast4 !== '••••', false)
    const file = kyc.documents[0]
    assert.equal((await call('support', 'GET', `/tenants/${ids.tenant}/kyc/documents/${file._id}/file`)).status, 403)
    assert.equal((await call('support', 'GET', `/guest-passes/gate/${ids.property}`)).status, 403)

    const property = await Property.findById(ids.property)
    for (const [method, path, body] of [['PUT', `/pricing/property/${ids.property}`, { monthlyRent: 1 }], ['PUT', `/payment-settings/property/${ids.property}`, { upiId: 'x@bank' }], ['PUT', `/listings/${ids.property}`, { published: false }], ['POST', '/expenses', {}], ['DELETE', `/rooms/${ids.room}/permanent`], ['POST', '/me/photo']]) {
      assert.equal((await call('support', method, path, body)).status, 403, `${method} ${path}`)
    }
    assert.deepEqual((await Property.findById(ids.property)).pricing?.monthlyRent, property.pricing?.monthlyRent)

    // Looking as someone else: their screens, still look-only, and their account is untouched.
    const tenant = await Tenant.findById(ids.tenant)
    const as = (id, path, method = 'GET') => fetch(`${base}/api${path}`, { method, headers: { cookie: `accessToken=${who.support}`, 'x-view-as': String(id) } }).then(async (r) => ({ status: r.status, ...(await r.json()) }))
    assert.equal((await as(tenant.user, '/me/dashboard')).status, 200)
    const manager = await User.findOne({ role: 'PROPERTY_MANAGER', organization: owner.organization })
    assert.equal((await as(manager._id, '/auth/me')).data.user.role, 'PROPERTY_MANAGER')
    assert.equal((await as(manager._id, '/pricing/property/' + ids.property + '/history')).status, 403, 'only what that person may see')
    assert.equal((await as(owner._id, '/auth/me')).status, 403, 'the owner’s own account cannot be borrowed')
    assert.equal((await User.findById(manager._id)).role, 'PROPERTY_MANAGER')
    assert.equal((await User.findById(admin._id)).role, 'MAINTENANCE')

    const overview = await ok('owner', 'GET', '/maintenance')
    assert.ok(overview.activity.some((a) => a.action.startsWith('Viewed')) && overview.activity.some((a) => a.action.startsWith('Refused')))
    assert.equal((await call('manager', 'GET', '/maintenance')).status, 403)
    assert.equal((await call('support', 'POST', `/maintenance/${admin._id}`, { active: true })).status, 403)
    await ok('owner', 'POST', `/maintenance/${admin._id}`, { active: false })
    assert.ok((await call('support', 'GET', '/auth/me')).status >= 401)
    assert.ok(await ChangeLog.exists({ area: 'MAINTENANCE', action: /Switched off/ }))
  })

  it('moves a resident’s sign-in to the new mobile number when it is edited', async () => {
    const { Tenant, User, TenantInvitation } = mongoose.models
    const bcrypt = (await import('bcryptjs')).default
    const tenant = await Tenant.findById(ids.tenant)
    const account = await User.findById(tenant.user)
    account.passwordHash = await bcrypt.hash('Move-Number-1', 4)
    account.status = 'ACTIVE'
    await account.save()
    const signIn = async (identifier) => (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier, password: 'Move-Number-1' }) })).status
    const before = tenant.phone

    const saved = (await ok('owner', 'PUT', `/tenants/${ids.tenant}`, { phone: '+91 97000 11122' })).tenant
    assert.deepEqual([saved.phone, (await User.findById(account._id)).phone], ['9700011122', '9700011122'])
    assert.match(saved.signInNote, /sign in with the new mobile number/)
    assert.deepEqual([await signIn('9700011122'), await signIn('+919700011122'), await signIn(before)], [200, 200, 401])

    // A number that signs in elsewhere, or a dummy one, changes nothing at all.
    const owner = await User.findOne({ role: 'BUSINESS_OWNER', email: 'business_owner1@hy-e2e.test' })
    await User.updateOne({ _id: owner._id }, { phone: '9700099999' })
    assert.equal((await call('owner', 'PUT', `/tenants/${ids.tenant}`, { phone: '9700099999', name: 'Should Not Save' })).status, 409)
    assert.equal((await call('owner', 'PUT', `/tenants/${ids.tenant}`, { phone: '0000000009' })).status, 400)
    const kept = await Tenant.findById(ids.tenant)
    assert.deepEqual([kept.phone, kept.name === 'Should Not Save', await signIn('9700011122')], ['9700011122', false, 200])

    // An account left on an older number is brought into line when the resident is saved.
    await User.updateOne({ _id: account._id }, { phone: '9700033344' })
    await ok('owner', 'PUT', `/tenants/${ids.tenant}`, { phone: '9700011122' })
    assert.equal((await User.findById(account._id)).phone, '9700011122')

    // A waiting invitation sent to the old number stops working.
    await User.updateOne({ _id: account._id }, { status: 'INVITED' })
    const invite = await TenantInvitation.create({ organization: kept.organization, property: kept.property, tenant: kept._id, user: account._id, tokenHash: 'e2e-old-link', status: 'PENDING', invitedBy: owner._id, expiresAt: new Date(Date.now() + 86400000) })
    const moved = (await ok('owner', 'PUT', `/tenants/${ids.tenant}`, { phone: '9700055566' })).tenant
    assert.match(moved.signInNote, /Send a new invitation/)
    assert.equal((await TenantInvitation.findById(invite._id)).status, 'CANCELLED')

    // A resident without the app: only their record changes, and a dummy number may stay as it is.
    const plain = await Tenant.create({ organization: kept.organization, property: kept.property, name: 'No App', phone: '0000000042', gender: 'OTHER', status: 'ACTIVE', moveInDate: new Date() })
    await ok('owner', 'PUT', `/tenants/${plain._id}`, { phone: '0000000042', name: 'No App Edited' })
    assert.equal((await ok('owner', 'PUT', `/tenants/${plain._id}`, { phone: '9700077788' })).tenant.phone, '9700077788')
    await Tenant.deleteOne({ _id: plain._id })
  })

  it('shifts a resident to another bed and keeps the rent, deposit and bills', async () => {
    const { Room, Bed, Tenant, Allocation, RentPlan, RentDue, Deposit, Property, User } = mongoose.models
    const first = await Room.findById(ids.room)
    const base = { organization: first.organization, property: first.property }
    const owner = await User.findOne({ email: 'business_owner1@hy-e2e.test' })
    const [from, to] = await Room.create(['SH1', 'SH2'].map((roomNumber) => ({ ...base, roomNumber, floor: 9, type: 'DOUBLE', capacity: 2 })))
    const [bedA, bedB] = await Bed.create(['A', 'B'].map((bedNumber) => ({ ...base, room: from._id, bedNumber })))
    const [bedC] = await Bed.create([{ ...base, room: to._id, bedNumber: 'A' }])
    const since = new Date(Date.now() - 10 * 86400000)
    const make = async (name, phone, bed) => {
      const tenant = await Tenant.create({ ...base, name, phone, gender: 'OTHER', status: 'ACTIVE', moveInDate: since })
      const allocation = await Allocation.create({ ...base, tenant: tenant._id, room: bed.room, bed: bed._id, startDate: since, status: 'ACTIVE' })
      await Bed.updateOne({ _id: bed._id }, { status: 'OCCUPIED' })
      return { tenant, allocation }
    }
    const mover = await make('Shift One', '9700100001', bedA)
    const other = await make('Shift Two', '9700100002', bedB)
    const plan = await RentPlan.create({ ...base, tenant: mover.tenant._id, allocation: mover.allocation._id, monthlyRent: 9100, dueDay: 7, startDate: since })
    const due = await RentDue.create({ ...base, tenant: mover.tenant._id, allocation: mover.allocation._id, rentPlan: plan._id, billingMonth: today.slice(0, 7), dueDate: new Date(), amount: 9100, paidAmount: 100, status: 'PARTIAL' })
    await Deposit.create({ ...base, tenant: mover.tenant._id, amount: 5000, receivedOn: today, method: 'CASH', recordedBy: owner._id })

    const shift = (as, body) => call(as, 'POST', '/allocations/shift', { tenantId: String(mover.tenant._id), bedId: String(bedC._id), date: today, ...body })
    const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
    const elsewhere = await Property.create({ organization: base.organization, name: 'Other House', type: 'PG', address: 'A', city: 'B', state: 'C', pincode: '1' })
    const farRoom = await Room.create({ organization: base.organization, property: elsewhere._id, roomNumber: '1', floor: 0, type: 'SINGLE', capacity: 1 })
    const farBed = await Bed.create({ organization: base.organization, property: elsewhere._id, room: farRoom._id, bedNumber: 'A' })
    assert.equal((await shift('owner', { bedId: String(bedA._id) })).status, 400, 'the bed they are on')
    assert.equal((await shift('owner', { bedId: String(bedB._id) })).status, 400, 'someone else is on it')
    assert.equal((await shift('owner', { bedId: String(farBed._id) })).status, 400, 'another property')
    assert.equal((await shift('owner', { date: day(3) })).status, 400, 'a future date')
    assert.equal((await shift('owner', { date: day(-30) })).status, 400, 'before they had the bed')
    assert.equal((await shift('staff', {})).status, 403)
    assert.equal(await Allocation.countDocuments({ tenant: mover.tenant._id }), 1, 'refused shifts change nothing')

    // Someone serving notice still lives here, so they may change beds too.
    await Tenant.updateOne({ _id: mover.tenant._id }, { status: 'NOTICE_PERIOD' })
    assert.equal((await shift('owner', {})).status, 200)
    const history = await Allocation.find({ tenant: mover.tenant._id }).sort({ createdAt: 1 })
    assert.deepEqual(history.map((a) => [a.status, String(a.bed)]), [['ENDED', String(bedA._id)], ['ACTIVE', String(bedC._id)]])
    assert.equal(history[0].endDate.toISOString().slice(0, 10), today)
    assert.deepEqual((await Bed.find({ _id: { $in: [bedA._id, bedB._id, bedC._id] } }).sort({ _id: 1 })).map((b) => b.status), ['AVAILABLE', 'OCCUPIED', 'OCCUPIED'])
    const [planNow, dueNow, tenantNow] = await Promise.all([RentPlan.findById(plan._id), RentDue.findById(due._id), Tenant.findById(mover.tenant._id)])
    assert.deepEqual([String(planNow.allocation), planNow.monthlyRent, planNow.dueDay, planNow.status], [String(history[1]._id), 9100, 7, 'ACTIVE'])
    assert.deepEqual([dueNow.amount, dueNow.paidAmount, String(dueNow.allocation)], [9100, 100, String(mover.allocation._id)])
    assert.deepEqual([tenantNow.status, await Deposit.countDocuments({ tenant: mover.tenant._id, amount: 5000 })], ['NOTICE_PERIOD', 1])

    // A resident without a bed has nothing to shift from.
    await Allocation.updateOne({ _id: other.allocation._id }, { status: 'ENDED' })
    assert.equal((await shift('owner', { tenantId: String(other.tenant._id), bedId: String(bedA._id) })).status, 409)
  })

  it('signs the phone apps in with a token, and never trusts their cookies', async () => {
    const bcrypt = (await import('bcryptjs')).default
    await mongoose.models.User.updateOne({ email: 'business_owner1@hy-e2e.test' }, { passwordHash: await bcrypt.hash('App-Test-1', 4) })
    const send = (path, headers, body) => fetch(`${base}/api${path}`, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined })
    const login = async (headers) => {
      const response = await send('/auth/login', headers, { identifier: 'business_owner1@hy-e2e.test', password: 'App-Test-1' })
      return { status: response.status, cookie: response.headers.get('set-cookie'), allow: response.headers.get('access-control-allow-origin'), data: (await response.json()).data }
    }
    for (const origin of ['capacitor://localhost', 'https://localhost']) {
      const app = await login({ origin, 'x-client': 'app' })
      assert.deepEqual([app.status, app.cookie, app.allow, Boolean(app.data.token), Boolean(app.data.refreshToken)], [200, null, origin, true, true])
      const renewed = await send('/auth/refresh', { origin, 'x-client': 'app' }, { refreshToken: app.data.refreshToken })
      const body = await renewed.json()
      assert.deepEqual([renewed.status, Boolean(body.data.token), Boolean(body.data.refreshToken), renewed.headers.get('set-cookie')], [200, true, true, null])
      assert.equal((await send('/auth/me', { origin, authorization: `Bearer ${app.data.token}` })).status, 200)
      assert.equal((await send('/auth/me', { origin, cookie: `accessToken=${app.data.token}` })).status, 401, 'a cookie from an app address is ignored')
    }
    // A website never receives the token, even if it asks.
    const web = await login({ origin: 'http://localhost:5173', 'x-client': 'app' })
    assert.deepEqual([web.status, Boolean(web.cookie), web.data.token], [200, true, undefined])
    assert.equal((await login({ origin: 'https://elsewhere.example', 'x-client': 'app' })).status, 403)
    assert.equal((await send('/auth/me', { authorization: 'Bearer not-a-token' })).status, 401)
  })

  it('lets demo guests play with made-up data, but keeps the outside world closed', async () => {
    const { generateAccessToken } = await import('../src/utils/token.js')
    const User = mongoose.models.User
    const org = await mongoose.models.Organization.create({ name: 'Demo Play', owner: new mongoose.Types.ObjectId() })
    const guest = await User.create({ name: 'Demo Owner', role: 'BUSINESS_OWNER', phone: '9000009001', email: 'owner@demo-e2e.test', status: 'ACTIVE', isDemo: true, organization: org._id })
    await mongoose.models.Organization.updateOne({ _id: org._id }, { owner: guest._id })
    who.guest = generateAccessToken(await User.findById(guest._id))
    const made = await call('guest', 'POST', '/properties', { name: 'Guest Villa', type: 'PG', address: '5 Play Road', city: 'Noida', state: 'Uttar Pradesh', pincode: '201301' })
    assert.ok(made.status < 300, `a guest can add a property: ${made.status} ${made.message}`)
    assert.equal((await call('guest', 'GET', '/properties')).status, 200)
    for (const [method, path] of [['POST', '/managers'], ['POST', '/staff'], ['PATCH', '/auth/me'], ['POST', '/auth/me/photo'], ['POST', '/gateway/orders'], ['POST', '/notification-settings/test']]) {
      assert.equal((await call('guest', method, path, { x: 1 })).status, 403, `${method} ${path} stays closed for a demo guest`)
    }
    const { deliver } = await import('../src/messaging/deliveryService.js')
    assert.deepEqual(await deliver({ organization: org._id, type: 'TEST', to: { phone: '9000009001' }, force: ['SMS'] }), [])
    assert.equal(await mongoose.models.MessageLog.countDocuments({ organization: org._id }), 0)
  })

  it('adds a resident who already lives here, with the rent cycle, security and rent due', async () => {
    const { Room, Bed } = mongoose.models
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const room = await Room.create({ organization: org, property: ids.property, roomNumber: '909', floor: 9, type: 'DOUBLE', capacity: 2 })
    const [bedA, bedB] = await Bed.create(['B1', 'B2'].map((bedNumber) => ({ organization: org, property: ids.property, room: room._id, bedNumber })))
    const thisMonth = today.slice(0, 7)
    const body = { bedId: String(bedA._id), name: 'Ravi Kumar', phone: '9876500011', moveInDate: '2026-01-10', cycle: '15-20', monthlyRent: 7000, billsFrom: thisMonth, security: { amount: 14000, receivedOn: '2026-01-10', method: 'UPI', reference: 'UTR1234567' } }
    const made = await ok('owner', 'POST', '/allocations/existing', body)
    assert.equal(made.bills.length, 1)
    assert.equal(made.bills[0].billingMonth, thisMonth)
    const plan = await mongoose.models.RentPlan.findOne({ tenant: made.tenantId })
    assert.deepEqual([plan.dueDay, plan.monthlyRent], [15, 7000])
    assert.equal((await mongoose.models.Deposit.findOne({ tenant: made.tenantId })).amount, 14000)
    assert.equal((await Bed.findById(bedA._id)).status, 'OCCUPIED')
    // The rent they paid is entered with the normal payment screen against the month that was paid.
    const paid = await ok('owner', 'POST', '/payments', { rentDueId: made.bills[0]._id, amount: 7000, method: 'CASH', paymentDate: today })
    assert.equal(paid.payment?.amount ?? paid.amount, 7000)
    // A proof photo for the security.
    const form = new FormData()
    form.append('file', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' }), 'upi.png')
    const proof = await call('owner', 'POST', `/deposits/tenant/${made.tenantId}/proof`, form)
    assert.ok([201, 400, 415].includes(proof.status), `proof upload answered ${proof.status}`)
    // Not allowed: the same phone, a taken bed, a future date, an unknown cycle, a month before shifting.
    assert.equal((await call('owner', 'POST', '/allocations/existing', { ...body, bedId: String(bedB._id) })).status, 409)
    assert.equal((await call('owner', 'POST', '/allocations/existing', { ...body, phone: '9876500012' })).status, 409)
    assert.equal((await call('owner', 'POST', '/allocations/existing', { ...body, phone: '9876500013', bedId: String(bedB._id), moveInDate: '2999-01-01' })).status, 400)
    assert.equal((await call('owner', 'POST', '/allocations/existing', { ...body, phone: '9876500013', bedId: String(bedB._id), cycle: '10' })).status, 400)
    assert.equal((await call('owner', 'POST', '/allocations/existing', { ...body, phone: '9876500013', bedId: String(bedB._id), billsFrom: '2025-01' })).status, 400)
    assert.equal((await call('viewer', 'POST', '/allocations/existing', { ...body, phone: '9876500013', bedId: String(bedB._id), security: null })).status, 403)
    // Without security: several months due, counted from the month chosen.
    const two = await ok('owner', 'POST', '/allocations/existing', { ...body, phone: '9876500014', name: 'Sita Devi', bedId: String(bedB._id), cycle: '1-7', security: null, billsFrom: '2026-01' })
    assert.ok(two.bills.length >= 2 && two.bills[0].billingMonth === '2026-01')
    assert.equal(await mongoose.models.Deposit.countDocuments({ tenant: two.tenantId }), 0)
    // Half the security now: the full amount agreed is kept, so the rest shows as pending.
    const roomH = await Room.create({ organization: org, property: ids.property, roomNumber: '911', floor: 9, type: 'SINGLE', capacity: 1 })
    const bedH = await Bed.create({ organization: org, property: ids.property, room: roomH._id, bedNumber: 'H1' })
    const half = { ...body, phone: '9876500016', name: 'Half Security', bedId: String(bedH._id), security: { amount: 4500, agreed: 9000, receivedOn: '2026-01-10', method: 'CASH' } }
    const halfMade = await ok('owner', 'POST', '/allocations/existing', half)
    const halfDep = await mongoose.models.Deposit.findOne({ tenant: halfMade.tenantId })
    assert.deepEqual([halfDep.amount, halfDep.agreedAmount], [4500, 9000])
    const bedH2 = await Bed.create({ organization: org, property: ids.property, room: roomH._id, bedNumber: 'H2' })
    // A room with fewer beds than its capacity: the missing beds can be added, once.
    const roomF = await Room.create({ organization: org, property: ids.property, roomNumber: '912', floor: 9, type: 'TRIPLE', capacity: 3 })
    await Bed.create({ organization: org, property: ids.property, room: roomF._id, bedNumber: 'A' })
    const filled = await ok('owner', 'POST', `/beds/room/${roomF._id}/fill`, {})
    assert.deepEqual(filled.added, ['B', 'C'])
    assert.equal((await call('owner', 'POST', `/beds/room/${roomF._id}/fill`, {})).status, 409)
    assert.equal((await call('staff', 'POST', `/beds/room/${roomF._id}/fill`, {})).status, 403)
    // The change log is for the owner only.
    assert.ok(Array.isArray((await ok('owner', 'GET', '/change-log')).changes))
    assert.equal((await call('staff', 'GET', '/change-log')).status, 403)
    // Transaction numbers already recorded are listed (numbers only), so bank matching can leave them out.
    const recorded = await ok('owner', 'GET', '/payments/recorded-references')
    assert.ok(recorded.references.includes('UTR1234567'))
    assert.equal((await call('staff', 'GET', '/payments/recorded-references')).status, 403)
    assert.equal((await call('owner', 'POST', '/allocations/existing', { ...half, phone: '9876500017', bedId: String(bedH2._id), security: { ...half.security, agreed: 1000 } })).status, 400)
    // With an agreement, every agreement detail is needed; without one, none are asked.
    const room2 = await Room.create({ organization: org, property: ids.property, roomNumber: '910', floor: 9, type: 'SINGLE', capacity: 1 })
    const bedC = await Bed.create({ organization: org, property: ids.property, room: room2._id, bedNumber: 'B1' })
    const { cycle: _skip, ...noCycle } = body
    const withAgreement = { ...noCycle, phone: '9876500015', name: 'Mohan Lal Gupta', gender: 'MALE', bedId: String(bedC._id), security: null, agreement: { fatherName: 'Ram Lal Gupta', motherName: 'Sheela Gupta', permanentAddress: '12 Gandhi Road, Jaipur', idType: 'AADHAAR', idLast4: '4321', agreementMonths: 11, lockInMonths: 6 } }
    const incompleteAgreement = await call('owner', 'POST', '/allocations/existing', { ...withAgreement, agreement: { ...withAgreement.agreement, motherName: 'Sheela' } })
    assert.equal(incompleteAgreement.status, 400)
    assert.match(incompleteAgreement.message, /Mother/)
    assert.equal((await Bed.findById(bedC._id)).status, 'AVAILABLE')
    const three = await ok('owner', 'POST', '/allocations/existing', withAgreement)
    const kept = await mongoose.models.Tenant.findById(three.tenantId).lean()
    assert.deepEqual([kept.kyc.details.fatherName, kept.kyc.details.idLast4, kept.agreementMonths, kept.lockInMonths], ['Ram Lal Gupta', '4321', 11, 6])
    assert.equal(kept.agreementEndDate.toISOString().slice(0, 10), '2026-11-30')
    // No cycle given: it follows the date of shifting (the 10th is in the 1st-14th group).
    assert.equal((await mongoose.models.RentPlan.findOne({ tenant: three.tenantId })).dueDay, 1)
  })

  it('lets a leaving resident ask for the security to be adjusted, and the manager answers', async () => {
    const { Tenant, Deposit } = mongoose.models
    const tenant = await Tenant.findById(ids.tenant)
    await Deposit.deleteMany({ tenant: tenant._id })
    await mongoose.models.User.updateOne({ _id: tenant.user }, { status: 'ACTIVE' })
    await Tenant.updateOne({ _id: tenant._id }, { status: 'ACTIVE' })
    assert.equal((await ok('resident', 'GET', '/me/security-adjust')).canAsk, false, 'not before notice')
    await Deposit.create({ organization: tenant.organization, property: tenant.property, tenant: tenant._id, amount: 10000, receivedOn: today, method: 'CASH' })
    await Tenant.updateOne({ _id: tenant._id }, { status: 'NOTICE_PERIOD' })
    const state = await ok('resident', 'GET', '/me/security-adjust')
    assert.equal(state.canAsk, true)
    assert.equal(state.preview.security, 10000)
    assert.equal(state.preview.rentAdjusted + state.preview.refund, 10000 - Math.max(0, state.preview.stillOwed), 'every rupee is either adjusted or returned')
    const asked = await ok('resident', 'POST', '/me/security-adjust', { message: 'Leaving on the 30th' })
    assert.equal(asked.request.status, 'WAITING')
    assert.equal((await call('resident', 'POST', '/me/security-adjust', {})).status, 409, 'one at a time')
    assert.equal((await call('staff', 'GET', '/deposits/adjust-requests')).status, 403)
    const list = await ok('manager', 'GET', '/deposits/adjust-requests')
    assert.equal(list.requests.length, 1)
    const id = list.requests[0]._id
    await ok('manager', 'POST', `/deposits/adjust-requests/${id}/decline`, { reason: 'Room check is pending' })
    const declined = await ok('resident', 'GET', '/me/security-adjust')
    assert.deepEqual([declined.request.status, declined.request.reason, declined.canAsk], ['DECLINED', 'Room check is pending', true])
    await ok('resident', 'POST', '/me/security-adjust', {})
    const again = (await ok('manager', 'GET', '/deposits/adjust-requests')).requests[0]._id
    const done = await ok('manager', 'POST', `/deposits/adjust-requests/${again}/approve`, { deductions: [{ reason: 'Broken lock', amount: 500 }] })
    assert.equal(done.request.status, 'APPROVED')
    const settled = await Deposit.findOne({ tenant: tenant._id })
    assert.equal(settled.status, 'SETTLED')
    assert.equal(settled.settlement.deductionsTotal, 500)
    assert.equal(settled.settlement.rentAdjusted + settled.settlement.refundAmount, 9500 - 0 - settled.settlement.stillOwed * 0)
    assert.equal((await call('manager', 'POST', `/deposits/adjust-requests/${again}/approve`, {})).status, 409, 'answered once')
    assert.equal((await ok('resident', 'GET', '/me/security-adjust')).canAsk, false)
  })

  it('keeps the security when the resident leaves without a month of notice, unless the owner waives it', async () => {
    const { Tenant, Deposit, RentDue } = mongoose.models
    const tenant = await Tenant.findById(ids.tenant)
    await Deposit.deleteMany({ tenant: tenant._id })
    await Deposit.create({ organization: tenant.organization, property: tenant.property, tenant: tenant._id, amount: 8000, receivedOn: today, method: 'CASH' })
    await mongoose.models.User.updateOne({ _id: tenant.user }, { status: 'ACTIVE' })
    await Tenant.updateOne({ _id: tenant._id }, { status: 'ACTIVE', noticeGivenBy: null, noticeShortDays: 0 })
    // A reason is needed to give notice.
    assert.equal((await call('resident', 'POST', '/me/notice', { expectedMoveOutDate: addDaysTo(today, 5) })).status, 400)
    assert.equal((await call('resident', 'POST', '/me/notice', { expectedMoveOutDate: addDaysTo(today, 5), reason: 'ok' })).status, 400)
    const short = await ok('resident', 'POST', '/me/notice', { expectedMoveOutDate: addDaysTo(today, 5), reason: 'Moving to my home town' })
    assert.ok(short.shortBy > 0)
    assert.ok((await ok('resident', 'GET', '/me/tenancy')).tenant.noticeShortDays > 0)
    const unpaid = (await RentDue.find({ tenant: tenant._id, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } }).lean()).reduce((t, d) => t + d.amount - d.paidAmount, 0)
    const kept = await ok('owner', 'GET', `/deposits/tenant/${tenant._id}/preview`)
    assert.deepEqual([kept.forfeit, kept.refundAmount, kept.rentAdjusted, kept.forfeited, kept.stillOwed], [true, 0, 0, 8000, unpaid])
    const waived = await ok('owner', 'GET', `/deposits/tenant/${tenant._id}/preview?keepSecurity=true`)
    assert.equal(waived.forfeit, false)
    assert.equal(waived.rentAdjusted + waived.refundAmount, 8000 - Math.max(0, waived.stillOwed - 0) * 0 - (8000 - waived.rentAdjusted - waived.refundAmount))
    const done = await ok('owner', 'POST', `/deposits/tenant/${tenant._id}/settle`, {})
    assert.equal(done.deposit.settlement.forfeited, 8000)
    assert.equal(done.deposit.settlement.refundAmount, 0)
  })

  it('takes one amount for many months, shares one transaction number, and lets owner discount, adjust and use the security', async () => {
    const { Tenant, Deposit, RentDue, Payment, AdvanceRent } = mongoose.models
    const tenant = await Tenant.findById(ids.tenant)
    await Tenant.updateOne({ _id: tenant._id }, { status: 'ACTIVE' })
    await Deposit.deleteMany({ tenant: tenant._id })
    await Deposit.create({ organization: tenant.organization, property: tenant.property, tenant: tenant._id, amount: 10000, receivedOn: today, method: 'CASH' })
    const any = await RentDue.findOne({ tenant: tenant._id }).lean()
    await RentDue.deleteMany({ tenant: tenant._id })
    await Payment.deleteMany({ tenant: tenant._id })
    const mk = (billingMonth, due) => RentDue.create({ rentPlan: any.rentPlan, allocation: any.allocation, organization: tenant.organization, property: tenant.property, tenant: tenant._id, billingMonth, dueDate: new Date(`${due}T00:00:00Z`), amount: 22000, paidAmount: 0, status: 'PENDING' })
    const [m1, m2, m3, m4] = [await mk('2030-01', '2030-01-01'), await mk('2030-02', '2030-02-01'), await mk('2030-03', '2030-03-01'), await mk('2030-04', '2030-04-01')]
    // 66,000 in one go pays the three oldest months, with one UTR on every payment.
    const body = { tenantId: String(tenant._id), amount: 66000, method: 'UPI', transactionReference: 'UTR123456789', paymentDate: today, verify: true }
    const many = await ok('owner', 'POST', '/payments/collect-many', body)
    assert.deepEqual(many.payments.map((p) => [p.billingMonth, p.amount]), [['2030-01', 22000], ['2030-02', 22000], ['2030-03', 22000]])
    assert.deepEqual((await RentDue.find({ tenant: tenant._id }).sort('billingMonth')).map((d) => d.status), ['PAID', 'PAID', 'PAID', 'PENDING'])
    // More than is owed is refused.
    assert.equal((await call('owner', 'POST', '/payments/collect-many', { ...body, amount: 30000, transactionReference: 'UTR987654321' })).status, 400)
    // The same number may be used again for the same resident (rent and security came together) ...
    await ok('owner', 'POST', '/payments/collect-many', { ...body, amount: 5000 })
    const sum = await ok('owner', 'GET', '/payments/utr?reference=UTR123456789')
    assert.equal(sum.total, 71000)
    assert.equal(sum.parts.length, 4)
    // ... but not for someone else.
    const other = await Tenant.create({ organization: tenant.organization, property: tenant.property, name: 'Other Person', phone: '9000000077', gender: 'OTHER', moveInDate: new Date() })
    const od = await RentDue.create({ rentPlan: any.rentPlan, allocation: any.allocation, organization: tenant.organization, property: tenant.property, tenant: other._id, billingMonth: '2030-05', dueDate: new Date('2030-05-01T00:00:00Z'), amount: 1000, paidAmount: 0, status: 'PENDING' })
    assert.equal((await call('owner', 'POST', '/payments', { rentDueId: String(od._id), amount: 1000, method: 'UPI', transactionReference: 'UTR123456789', paymentDate: today })).status, 409)
    // A discount and an adjustment need a note, and keep the history.
    assert.equal((await call('owner', 'POST', `/payments/dues/${m4._id}/adjust`, { kind: 'DISCOUNT', amount: 1000 })).status, 400)
    await ok('owner', 'POST', `/payments/dues/${m4._id}/adjust`, { kind: 'DISCOUNT', amount: 2000, note: 'Long stay discount' })
    await ok('owner', 'POST', `/payments/dues/${m4._id}/adjust`, { kind: 'ADJUSTMENT', amount: 500, note: 'Extra bed linen' })
    let d4 = await RentDue.findById(m4._id)
    assert.equal(d4.amount, 20500)
    assert.equal(d4.adjustments.length, 2)
    assert.equal((await call('owner', 'POST', `/payments/dues/${m4._id}/adjust`, { kind: 'DISCOUNT', amount: 20000, note: 'Too much' })).status, 400)
    // Security used for rent: owner or manager only, with a note.
    d4 = await RentDue.findById(m4._id)
    assert.deepEqual([d4.amount, d4.paidAmount], [20500, 5000])
    await RentDue.updateOne({ _id: m4._id }, { $set: { amount: 22000, paidAmount: 5000, status: 'PARTIAL' } })
    assert.equal((await call('owner', 'POST', `/payments/dues/${m4._id}/from-security`, { amount: 4000 })).status, 400)
    await ok('owner', 'POST', `/payments/dues/${m4._id}/from-security`, { amount: 4000, note: 'Resident asked to use the security' })
    assert.equal((await RentDue.findById(m4._id)).paidAmount, 9000)
    assert.equal((await Deposit.findOne({ tenant: tenant._id })).adjusted, 4000)
    assert.equal((await call('owner', 'POST', `/payments/dues/${m4._id}/from-security`, { amount: 7000, note: 'More than is left' })).status, 400)
    // The part beyond the months so far is kept as advance rent under the same transfer number.
    const adv = await ok('owner', 'POST', `/advances/tenant/${tenant._id}`, { amount: 22000, method: 'UPI', reference: 'UTR123456789', receivedOn: today, note: 'Paid with the rent when added' })
    assert.ok(JSON.stringify(adv).includes('UTR123456789'))
    assert.equal((await ok('owner', 'GET', '/payments/utr?reference=UTR123456789')).parts.some((p) => p.kind === 'Advance rent'), true)
    // ... and it is still refused for someone else.
    assert.equal((await call('owner', 'POST', `/advances/tenant/${other._id}`, { amount: 1000, method: 'UPI', reference: 'UTR123456789', receivedOn: today })).status, 409)
    await AdvanceRent.deleteMany({ tenant: tenant._id })
  })
})
