// Many people pressing the same button at the same moment, over HTTP: one bed goes to one person, one payment is
// saved and counted once. Uses its own throwaway database next to the one of leadFlow.e2e.test.js.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_race'; return u.toString() })()
const AT_ONCE = 25

describe('the same thing pressed many times at once', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, org, property, room, owner, cookie, n = 0
  const call = async (method, path, body, headers = {}) => {
    const response = await fetch(`${base}/api${path}`, {
      method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined,
    })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const together = (count, run) => Promise.all(Array.from({ length: count }, (_, i) => run(i)))
  const tally = (answers) => answers.reduce((t, a) => ({ ...t, [a.status]: (t[a.status] || 0) + 1 }), {})

  const at = () => ({ organization: org._id, property: property._id })
  const newBed = () => M.Bed.create({ ...at(), room: room._id, bedNumber: `B${++n}` })
  const newTenant = () => M.Tenant.create({ ...at(), name: `Person ${++n}`, phone: `98${String(n).padStart(8, '0')}`, gender: 'MALE', moveInDate: new Date('2026-11-01') })
  const newBill = async (tenant, billingMonth = '2026-12', amount = 1000) => M.RentDue.create({
    ...at(), tenant: tenant._id, allocation: new mongoose.Types.ObjectId(), rentPlan: new mongoose.Types.ObjectId(),
    billingMonth, dueDate: new Date(`${billingMonth}-01`), amount, paidAmount: 0, status: 'OVERDUE',
  })
  const pay = (bill, amount = 1000) => ({ rentDueId: String(bill._id), amount, method: 'CASH', paymentDate: '2026-12-10' })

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
    M = mongoose.models
    await Promise.all(Object.values(M).map((m) => m.init()))
    // dropDatabase can run after the first index build, so make sure they are all there.
    await Promise.all(Object.values(M).map((m) => m.createIndexes()))
    owner = await M.User.create({ name: 'Owner', role: 'BUSINESS_OWNER', phone: '9000000199', status: 'ACTIVE' })
    org = await M.Organization.create({ name: 'Race', owner: owner._id })
    await M.User.updateOne({ _id: owner._id }, { organization: org._id })
    property = await M.Property.create({ organization: org._id, type: 'PG', address: '1 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001', name: 'House' })
    room = await M.Room.create({ ...at(), roomNumber: '101', floor: 1, type: 'DORMITORY', capacity: 50 })
    const { generateAccessToken } = await import('../src/utils/token.js')
    cookie = `accessToken=${generateAccessToken(await M.User.findById(owner._id))}`
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    server?.close()
    await mongoose?.disconnect()
  })

  it('gives one bed to one of 25 people', async () => {
    const bed = await newBed()
    const people = await together(AT_ONCE, newTenant)
    const answers = await together(AT_ONCE, (i) => call('POST', '/allocations', { tenantId: String(people[i]._id), bedId: String(bed._id), startDate: '2026-12-01' }))
    assert.deepEqual(tally(answers), { 201: 1, 409: AT_ONCE - 1 })
    assert.equal(await M.Allocation.countDocuments({ bed: bed._id, status: 'ACTIVE' }), 1)
  })

  it('gives one person one bed, and leaves the other beds free', async () => {
    const tenant = await newTenant()
    const beds = await together(10, newBed)
    const answers = await together(10, (i) => call('POST', '/allocations', { tenantId: String(tenant._id), bedId: String(beds[i]._id), startDate: '2026-12-01' }))
    assert.deepEqual(tally(answers), { 201: 1, 409: 9 })
    assert.equal(await M.Bed.countDocuments({ _id: { $in: beds.map((b) => b._id) }, status: 'OCCUPIED' }), 1)
  })

  it('verifies a payment once and counts it once', async () => {
    const bill = await newBill(await newTenant())
    const { data } = await call('POST', '/payments', pay(bill, 400))
    const answers = await together(AT_ONCE, () => call('POST', `/payments/${data.payment._id}/verify`, {}))
    assert.deepEqual(tally(answers), { 200: 1, 409: AT_ONCE - 1 })
    assert.equal((await M.RentDue.findById(bill._id)).paidAmount, 400)
  })

  it('verifies different payments at the same moment without failing any', async () => {
    const payments = await together(10, async () => (await call('POST', '/payments', pay(await newBill(await newTenant())))).data.payment)
    const answers = await together(10, (i) => call('POST', `/payments/${payments[i]._id}/verify`, {}))
    assert.deepEqual(tally(answers), { 200: 10 })
    assert.equal(new Set(answers.map((a) => a.data.payment.receiptNumber)).size, 10)
  })

  it('never leaves a payment rejected after its money was counted', async () => {
    for (let round = 0; round < 10; round++) {
      const bill = await newBill(await newTenant())
      const id = (await call('POST', '/payments', pay(bill))).data.payment._id
      await Promise.all([call('POST', `/payments/${id}/verify`, {}), call('POST', `/payments/${id}/reject`, { notes: 'Not received' })])
      const [payment, due] = [await M.Payment.findById(id), await M.RentDue.findById(bill._id)]
      assert.equal(due.paidAmount, payment.status === 'VERIFIED' ? 1000 : 0, `payment is ${payment.status}`)
    }
  })

  it('saves a payment once when the same form is sent again', async () => {
    const bill = await newBill(await newTenant())
    const key = { 'Idempotency-Key': 'form-key-0001' }
    const answers = await together(AT_ONCE, () => call('POST', '/payments', pay(bill, 400), key))
    assert.deepEqual(tally(answers), { 201: AT_ONCE })
    assert.equal(new Set(answers.map((a) => a.data.payment._id)).size, 1)
    assert.equal(await M.Payment.countDocuments({ rentDue: bill._id }), 1)
    // Paid in full and verified, then sent once more: still the same payment, not an error.
    await call('POST', `/payments/${answers[0].data.payment._id}/verify`, {})
    assert.equal((await call('POST', '/payments', pay(bill, 400), key)).data.payment._id, answers[0].data.payment._id)
    // The key belongs to that one payment.
    assert.equal((await call('POST', '/payments', pay(bill, 300), key)).status, 409)
    assert.equal((await call('POST', '/payments', pay(bill, 300), { 'Idempotency-Key': 'x' })).status, 400)
    // Without a key, or with a new one, a second payment is a second payment.
    assert.equal((await call('POST', '/payments', pay(bill, 300))).status, 201)
    assert.equal((await call('POST', '/payments', pay(bill, 300), { 'Idempotency-Key': 'form-key-0002' })).status, 201)
  })

  it('saves one amount for many months once when it is sent again', async () => {
    const tenant = await newTenant()
    await newBill(tenant, '2026-11')
    await newBill(tenant, '2026-12')
    const body = { tenantId: String(tenant._id), amount: 1500, method: 'CASH', paymentDate: '2026-12-10', verify: true }
    const answers = await together(5, () => call('POST', '/payments/collect-many', body, { 'Idempotency-Key': 'lump-key-0001' }))
    assert.deepEqual(tally(answers), { 201: 5 })
    assert.equal(await M.Payment.countDocuments({ tenant: tenant._id }), 2)
    const bills = await M.RentDue.find({ tenant: tenant._id }).sort({ billingMonth: 1 })
    assert.deepEqual(bills.map((b) => b.paidAmount), [1000, 500])
  })

  it('ends a stay once and frees the bed for the next person', async () => {
    const [bed, first, second] = [await newBed(), await newTenant(), await newTenant()]
    const { data } = await call('POST', '/allocations', { tenantId: String(first._id), bedId: String(bed._id), startDate: '2026-12-01' })
    const answers = await together(5, () => call('POST', `/allocations/${data.allocation._id}/end`, { endDate: '2026-12-20' }))
    assert.equal(tally(answers)[200], 1, JSON.stringify(answers))
    assert.equal((await call('POST', '/allocations', { tenantId: String(second._id), bedId: String(bed._id), startDate: '2026-12-21' })).status, 201)
  })

  // One resident who is leaving, one unpaid month of 1000 and a security.
  const leaving = async (security = 5000, status = 'NOTICE_PERIOD') => {
    const tenant = await newTenant()
    await M.Tenant.updateOne({ _id: tenant._id }, { status })
    const bill = await newBill(tenant)
    const deposit = await M.Deposit.create({ ...at(), tenant: tenant._id, amount: security, agreedAmount: 10000, receivedOn: '2026-11-01', receipts: [{ amount: security, method: 'CASH', receivedOn: '2026-11-01' }] })
    return { tenant, bill, deposit }
  }
  const verified = (bill) => M.Payment.find({ rentDue: bill._id, status: 'VERIFIED' })
  const total = (rows) => rows.reduce((t, r) => t + r.amount, 0)

  it('settles a security once and cuts the rent once', async () => {
    const { tenant, bill } = await leaving()
    const answers = await together(10, () => call('POST', `/deposits/tenant/${tenant._id}/settle`, { deductions: [], refundMethod: 'CASH' }))
    assert.equal(total(await verified(bill)), 1000)
    assert.deepEqual(tally(answers), { 200: 1, 409: 9 })
    assert.equal((await M.Deposit.findOne({ tenant: tenant._id })).settlement.refundAmount, 4000)
  })

  it('pays rent from the security once', async () => {
    const { tenant, bill } = await leaving(5000, 'ACTIVE')
    const answers = await together(10, () => call('POST', `/payments/dues/${bill._id}/from-security`, { amount: 300, note: 'Asked by the resident' }))
    assert.deepEqual([total(await verified(bill)), (await M.RentDue.findById(bill._id)).paidAmount, (await M.Deposit.findOne({ tenant: tenant._id })).adjusted], [300, 300, 300])
    assert.equal(tally(answers)[409], 9)
  })

  it('keeps every rupee when a payment is verified while the security pays the same month', async () => {
    for (let round = 0; round < 10; round++) {
      const { bill } = await leaving(5000, 'ACTIVE')
      const id = (await call('POST', '/payments', pay(bill, 400))).data.payment._id
      await Promise.all([call('POST', `/payments/${id}/verify`, {}), call('POST', `/payments/dues/${bill._id}/from-security`, { amount: 300, note: 'Asked by the resident' })])
      assert.equal((await M.RentDue.findById(bill._id)).paidAmount, total(await verified(bill)))
    }
  })

  it('gives a discount once', async () => {
    const bill = await newBill(await newTenant())
    await together(10, () => call('POST', `/payments/dues/${bill._id}/adjust`, { kind: 'DISCOUNT', amount: 100, note: 'Festival' }))
    const after = await M.RentDue.findById(bill._id)
    assert.deepEqual([after.amount, after.adjustments.length], [900, 1])
  })

  it('collects a part of the security once', async () => {
    const { tenant } = await leaving(5000, 'ACTIVE')
    const answers = await together(10, () => call('POST', `/onboarding/${tenant._id}/deposit-payments`, { amount: 1000, method: 'CASH' }))
    const deposit = await M.Deposit.findOne({ tenant: tenant._id })
    assert.deepEqual([deposit.amount, total(deposit.receipts)], [6000, 6000], JSON.stringify(tally(answers)))
    assert.equal((await call('POST', `/onboarding/${tenant._id}/deposit-payments`, { amount: 1000, method: 'CASH' })).status, 409, 'the same again at once')
    assert.equal((await call('POST', `/onboarding/${tenant._id}/deposit-payments`, { amount: 500, method: 'CASH' })).status, 201, 'other money')
  })

  it('records an online payment once, next to a cash payment for the same month', async () => {
    const { recordGatewayPayment } = await import('../src/services/gatewayService.js')
    for (let round = 0; round < 10; round++) {
      const bill = await newBill(await newTenant())
      const orderId = `order_${++n}`
      await M.GatewayOrder.create({ ...at(), tenant: bill.tenant, rentDue: bill._id, orderId, amount: 600 })
      const id = (await call('POST', '/payments', pay(bill, 400))).data.payment._id
      await Promise.all([...Array.from({ length: 5 }, () => recordGatewayPayment({ orderId, paymentId: `pay_${orderId}` })), call('POST', `/payments/${id}/verify`, {})])
      const due = await M.RentDue.findById(bill._id)
      assert.deepEqual([due.paidAmount, due.status, total(await verified(bill))], [1000, 'PAID', 1000])
    }
  })

  it('does not lose an online payment when saving it fails half way', async (t) => {
    const { recordGatewayPayment } = await import('../src/services/gatewayService.js')
    const bill = await newBill(await newTenant())
    const orderId = `order_${++n}`
    await M.GatewayOrder.create({ ...at(), tenant: bill.tenant, rentDue: bill._id, orderId, amount: 1000 })
    const broken = t.mock.method(M.Payment, 'create', async () => { throw new Error('database went away') })
    await assert.rejects(recordGatewayPayment({ orderId, paymentId: `pay_${orderId}` }))
    broken.mock.restore()
    // Razorpay reports it again.
    await recordGatewayPayment({ orderId, paymentId: `pay_${orderId}` })
    assert.equal((await M.RentDue.findById(bill._id)).paidAmount, 1000)
  })
})
