// Delivery reports, reminders for many residents and rent paid from the security. Uses its own throwaway database.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_reports'; return u.toString() })()

describe('delivery reports and the daily job', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, at, owner, cookie, signReport, runDailyJobs
  const realFetch = globalThis.fetch
  const sentTo = []
  const id = () => new mongoose.Types.ObjectId()
  const report = (fields, signature) => realFetch(`${base}/api/message-reports/twilio`, {
    method: 'POST', body: new URLSearchParams(fields),
    headers: { 'x-twilio-signature': signature ?? signReport('https://hostel.test/api/message-reports/twilio', fields, 'test') },
  }).then((r) => r.status)
  const log = (sid) => M.MessageLog.findOne({ providerId: sid }).lean()

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/)
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, SMS_PROVIDER: 'twilio', WHATSAPP_PROVIDER: 'console', EMAIL_PROVIDER: 'console',
      TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'test', TWILIO_SMS_FROM: '+14155238886', FRONTEND_URL: 'https://hostel.test/',
    })
    // Twilio is pretended: nothing leaves this computer.
    let atOnce = 0
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith('https://api.twilio.com/')) return realFetch(url, options)
      const number = sentTo.push({ callback: options.body.get('StatusCallback'), atOnce: ++atOnce })
      await new Promise((resolve) => setTimeout(resolve, 20))
      atOnce--
      return Response.json({ sid: `SM${number}` }, { status: 201 })
    }
    const { default: app } = await import('../src/app.js')
    ;({ signReport } = await import('../src/messaging/deliveryReports.js'))
    ;({ runDailyJobs } = await import('../src/jobs/dailyJobs.js'))
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
    M = mongoose.models
    owner = await M.User.create({ name: 'Owner', role: 'BUSINESS_OWNER', phone: '9100000001', status: 'ACTIVE' })
    const org = await M.Organization.create({ name: 'Reports', owner: owner._id })
    owner.organization = org._id
    await owner.save()
    cookie = `accessToken=${(await import('../src/utils/token.js')).generateAccessToken(owner)}`
    const property = await M.Property.create({ organization: org._id, name: 'A', type: 'PG', address: '1 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' })
    at = { organization: org._id, property: property._id }
    await M.NotificationSettings.create({ organization: org._id, channels: { sms: true }, digest: false })
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => { globalThis.fetch = realFetch; server?.close(); await mongoose?.disconnect() })

  it('sends to many residents several at a time, stops in time, and finishes on the next run without repeating', async () => {
    const late = new Date(Date.now() - 36 * 60 * 60 * 1000)
    const tenants = await M.Tenant.create(Array.from({ length: 40 }, (_, i) => ({ ...at, name: `R${i} Test`, phone: `98000001${String(i).padStart(2, '0')}`, gender: 'MALE', moveInDate: new Date('2026-01-01') })))
    const today = new Date(); today.setHours(0, 0, 0, 0)
    await M.RentDue.create(tenants.map((t) => ({ ...at, tenant: t._id, rentPlan: id(), allocation: id(), billingMonth: '2026-11', amount: 5000, dueDate: new Date(Math.max(late, today - 24 * 60 * 60 * 1000)), status: 'OVERDUE' })))
    const [first] = await runDailyJobs({ organizationId: at.organization, until: Date.now() + 60 })
    assert.equal(first.error, undefined)
    assert.ok(first.remindersLeft > 0, 'time ran out')
    const [second] = await runDailyJobs({ organizationId: at.organization })
    assert.equal(second.remindersLeft, undefined)
    assert.equal(sentTo.length, 40)
    assert.equal(first.remindersSent + second.remindersSent, 40)
    assert.equal(new Set((await M.MessageLog.find().lean()).map((l) => String(l.tenant))).size, 40)
    assert.equal(Math.max(...sentTo.map((s) => s.atOnce)), 8)
    assert.ok(sentTo.every((s) => s.callback === 'https://hostel.test/api/message-reports/twilio'))
  })

  it('takes only reports signed by Twilio, in any order', async () => {
    assert.equal(await report({ MessageSid: 'SM1', MessageStatus: 'delivered' }, 'wrong'), 403)
    assert.equal(await report({ MessageSid: 'SM1', MessageStatus: 'delivered' }, ''), 403)
    assert.equal((await log('SM1')).delivery, null)
    assert.equal(await report({ MessageSid: 'SM1', MessageStatus: 'sent' }), 204)
    assert.equal((await log('SM1')).delivery, null)
    assert.equal(await report({ MessageSid: 'SM1', MessageStatus: 'read' }), 204)
    assert.equal(await report({ MessageSid: 'SM1', MessageStatus: 'delivered' }), 204)
    assert.equal(await report({ MessageSid: 'SM1', MessageStatus: 'failed', ErrorCode: '30003' }), 204)
    assert.deepEqual([(await log('SM1')).status, (await log('SM1')).delivery], ['SENT', 'READ'])
    assert.equal(await report({ MessageSid: 'SM2', MessageStatus: 'undelivered', ErrorCode: '30005' }), 204)
    assert.deepEqual([(await log('SM2')).status, (await log('SM2')).error], ['FAILED', 'This phone number does not exist.'])
    const failed = await (await realFetch(`${base}/api/notification-settings/logs?failed=true`, { headers: { cookie } })).json()
    assert.equal(failed.data.logs.length, 1)
  })

  it('keeps a report that comes before the message is written down', async () => {
    const early = report({ MessageSid: 'SMearly', MessageStatus: 'delivered' })
    await new Promise((resolve) => setTimeout(resolve, 200))
    await M.MessageLog.create({ ...at, type: 'TEST', channel: 'SMS', body: 'x', status: 'SENT', providerId: 'SMearly' })
    assert.equal(await early, 204)
    assert.equal((await log('SMearly')).delivery, 'DELIVERED')
  })

  it('does not let rent paid from the security be changed or removed', async () => {
    const due = await M.RentDue.findOne()
    const pay = (notes) => M.Payment.create({ ...at, tenant: due.tenant, rentDue: due._id, amount: 100, method: 'CASH', status: 'VERIFIED', paymentDate: new Date(), recordedBy: owner._id, notes })
    await M.RentDue.updateOne({ _id: due._id }, { paidAmount: 300 })
    const { correctPayment, removePayment } = await import('../src/services/paymentCorrectionService.js')
    const user = await M.User.findById(owner._id)
    for (const note of ['Adjusted from security deposit', 'Adjusted from security deposit. Leaving soon']) {
      const payment = await pay(note)
      await assert.rejects(removePayment({ user, paymentId: payment._id, reason: 'mistake' }), /cannot be changed here/)
      await assert.rejects(correctPayment({ user, paymentId: payment._id, reason: 'mistake', amount: 50 }), /cannot be changed here/)
    }
    await removePayment({ user, paymentId: (await pay('Paid at the desk'))._id, reason: 'mistake' })
  })
})
