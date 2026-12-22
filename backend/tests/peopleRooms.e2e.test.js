// Complaints, the room list at move-in and move-out, and residents from Excel, over HTTP.
// Uses its own throwaway database next to the one of leadFlow.e2e.test.js.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_rooms'; return u.toString() })()
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

describe('people and rooms', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, models
  const who = {}
  const ids = {}
  const call = async (as, method, path, body) => {
    const form = body instanceof FormData
    const response = await fetch(`${base}/api${path}`, {
      method, headers: { cookie: `accessToken=${who[as]}`, ...(body && !form ? { 'content-type': 'application/json' } : {}) }, body: form ? body : body && JSON.stringify(body),
    })
    return { status: response.status, type: response.headers.get('content-type'), ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message} ${JSON.stringify(result.errors || '')}`)
    return result.complaint || result.complaints || result.data
  }
  const status = async (...args) => (await call(...args)).status
  const photo = (text, type = 'image/png') => { const f = new FormData(); f.append('file', new Blob([PNG], { type }), 'p.png'); if (text) f.append('text', text); return f }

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
    const { User, Organization, Property, Room, Bed, Tenant, Allocation, PropertyManagerAssignment } = models
    const { generateAccessToken } = await import('../src/utils/token.js')
    const make = async (key, role, n) => { const u = await User.create({ name: key, role, phone: `910000000${n}`, status: 'ACTIVE' }); ids[key] = u._id; return u }
    const owner = await make('owner', 'BUSINESS_OWNER', 0)
    for (const [i, key] of ['manager', 'viewer', 'elsewhere'].entries()) await make(key, 'PROPERTY_MANAGER', i + 1)
    for (const [i, key] of ['ravi', 'sita'].entries()) await make(key, 'TENANT', i + 5)
    const org = await Organization.create({ name: 'Rooms', owner: owner._id })
    await User.updateMany({}, { organization: org._id })
    const stranger = await make('stranger', 'BUSINESS_OWNER', 9)
    await User.updateOne({ _id: stranger._id }, { organization: (await Organization.create({ name: 'Other', owner: stranger._id }))._id })
    const place = { organization: org._id, type: 'PG', address: '1 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' }
    const [a, b] = await Property.create([{ ...place, name: 'A' }, { ...place, name: 'B' }], { ordered: true })
    const give = (key, property, permissions) => PropertyManagerAssignment.create({ manager: ids[key], property, assignedBy: owner._id, permissions })
    await give('manager', a._id, ['VIEW_COMPLAINTS', 'MANAGE_COMPLAINTS', 'VIEW_TENANTS', 'EDIT_TENANTS', 'ADD_TENANTS', 'ADD_ALLOCATIONS', 'ADD_DUES'])
    await give('viewer', a._id, ['VIEW_COMPLAINTS', 'VIEW_TENANTS'])
    await give('elsewhere', b._id, ['VIEW_COMPLAINTS', 'MANAGE_COMPLAINTS', 'VIEW_TENANTS', 'EDIT_TENANTS'])
    const at = { organization: org._id, property: a._id }
    for (const [i, key] of ['ravi', 'sita'].entries()) {
      const room = await Room.create({ ...at, roomNumber: `10${i + 1}`, floor: 1, type: 'SINGLE', capacity: 1 })
      const bed = await Bed.create({ ...at, room: room._id, bedNumber: 'A', status: 'OCCUPIED' })
      const tenant = await Tenant.create({ ...at, name: key, phone: `980000000${i}`, gender: 'OTHER', moveInDate: new Date('2026-11-01'), user: ids[key] })
      await Allocation.create({ ...at, tenant: tenant._id, room: room._id, bed: bed._id, startDate: new Date('2026-11-01'), allocatedBy: owner._id })
      ids[`${key}Tenant`] = String(tenant._id)
    }
    const free = await Room.create({ ...at, roomNumber: '201', floor: 2, type: 'TRIPLE', capacity: 3 })
    await Bed.create(['A', 'B', 'C'].map((bedNumber) => ({ ...at, room: free._id, bedNumber })))
    ids.a = String(a._id)
    for (const key of ['owner', 'manager', 'viewer', 'elsewhere', 'ravi', 'sita', 'stranger']) who[key] = generateAccessToken(await User.findById(ids[key]))
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => { server?.close(); await mongoose?.disconnect() })

  it('takes a complaint from raised to confirmed, with messages, photos and one history', async () => {
    const made = await ok('ravi', 'POST', '/complaints', { title: 'Fan not working', description: 'It makes a noise.', category: 'ELECTRICAL', priority: 'HIGH' })
    const path = `/complaints/${made._id}`
    assert.equal((new Date(made.dueBy) - new Date(made.createdAt)) / 3600000 > 23.9, true)
    await ok('ravi', 'POST', `${path}/messages`, { text: 'Please come after 6 pm.' })
    const pictured = await ok('ravi', 'POST', `${path}/photo`, photo('Here it is'))
    const event = pictured.events.at(-1)
    assert.deepEqual([event.hasPhoto, event.text, event.fromResident, 'photo' in event], [true, 'Here it is', true, false])
    assert.equal((await call('manager', 'GET', `${path}/photo/${event._id}`)).type, 'image/png')
    assert.equal(await status('ravi', 'POST', `${path}/photo`, photo('', 'application/pdf')), 400)

    // Only the people of this complaint reach it.
    for (const person of ['sita', 'stranger', 'elsewhere']) {
      assert.ok([403, 404].includes(await status(person, 'GET', path)), person)
      assert.ok([403, 404].includes(await status(person, 'GET', `${path}/photo/${event._id}`)), person)
      assert.ok([403, 404].includes(await status(person, 'POST', `${path}/messages`, { text: 'hello' })), person)
      assert.ok([403, 404].includes(await status(person, 'GET', `${path}/assignees`)), person)
    }
    assert.equal(await status('ravi', 'GET', `${path}/assignees`), 403)
    assert.equal(await status('viewer', 'POST', `${path}/messages`, { text: 'hello' }), 403)
    assert.deepEqual(await ok('sita', 'GET', `/complaints?tenantId=${ids.raviTenant}`), [], 'a resident cannot ask for the complaints of another')

    // The owner can be given it too.
    await ok('manager', 'POST', `${path}/assign`, { assignedTo: String(ids.owner) })
    assert.equal(await status('manager', 'POST', `${path}/assign`, { assignedTo: String(ids.elsewhere) }), 403)
    assert.equal(await status('ravi', 'POST', `${path}/answer`, { fixed: true }), 409)
    await ok('manager', 'POST', `${path}/status`, { status: 'RESOLVED', resolutionNotes: 'New capacitor' })
    assert.equal(await status('ravi', 'POST', `${path}/answer`, { fixed: false }), 400, 'says what is wrong')
    assert.equal(await status('manager', 'POST', `${path}/answer`, { fixed: true }), 403)
    const again = await ok('ravi', 'POST', `${path}/answer`, { fixed: false, text: 'Still noisy' })
    assert.deepEqual([again.status, again.reopened, again.resolvedAt], ['IN_PROGRESS', 1, null])
    await ok('owner', 'POST', `${path}/status`, { status: 'RESOLVED' })
    const closed = await ok('ravi', 'POST', `${path}/answer`, { fixed: true })
    assert.equal(closed.status, 'CLOSED')
    assert.deepEqual(closed.events.map((e) => e.kind), ['RAISED', 'MESSAGE', 'MESSAGE', 'ASSIGNED', 'STATUS', 'NOT_FIXED', 'STATUS', 'CONFIRMED'])
    assert.equal(await status('ravi', 'POST', `${path}/messages`, { text: 'one more' }), 409)
    assert.equal(await status('owner', 'POST', `${path}/status`, { status: 'OPEN' }), 400)
    // An edit cannot jump over the steps.
    assert.equal(await status('owner', 'PATCH', path, { status: 'OPEN' }), 400)
    await ok('owner', 'DELETE', path)
    assert.equal(await models.StoredFile.countDocuments(), 0, 'its photos are deleted with it')
  })

  it('lets the team raise a complaint for a resident without choosing the room', async () => {
    const made = await ok('manager', 'POST', '/complaints', { propertyId: ids.a, tenantId: ids.sitaTenant, title: 'Tap leaking', description: 'In the bathroom.', category: 'PLUMBING' })
    assert.equal(made.room.roomNumber, '102')
    assert.equal(await status('viewer', 'POST', '/complaints', { tenantId: ids.sitaTenant, title: 'Tap leaking', description: 'In the bathroom.', category: 'PLUMBING' }), 403)
    // Made before the time limit existed: it still has one, and a first line.
    await models.Complaint.collection.updateOne({ _id: new mongoose.Types.ObjectId(made._id) }, { $unset: { events: '', dueBy: '' }, $set: { createdAt: new Date('2026-01-01') } })
    const [old] = await ok('sita', 'GET', '/complaints')
    assert.deepEqual([old.late, 'events' in old], [true, false])
    assert.equal((await ok('sita', 'GET', `/complaints/${made._id}`)).events[0].kind, 'RAISED')
    await ok('sita', 'POST', `/complaints/${made._id}/messages`, { text: 'Any news?' })
  })

  it('keeps the room list: made, agreed, checked again and carried to the security', async () => {
    const path = `/checklists/${ids.raviTenant}`
    const item = (name, condition, more) => ({ name, count: 1, condition, note: '', ...more })
    assert.equal(await status('viewer', 'PUT', `${path}/move-in`, { items: [], finish: false }), 403)
    assert.ok([403, 404].includes(await status('stranger', 'GET', path)))
    assert.equal(await status('sita', 'GET', path), 404)
    assert.equal(await status('manager', 'PUT', `${path}/move-in`, { items: [item('Fan', null)], finish: true }), 400, 'every item needs its condition')
    let { checklist } = await ok('manager', 'PUT', `${path}/move-in`, { items: [item('Fan', 'GOOD'), item('Chair', 'WORN'), item('Key', 'GOOD', { count: 2 })] })
    assert.equal((await ok('ravi', 'GET', '/checklists/me')).checklist, null, 'not shown before it is finished')
    await ok('manager', 'POST', `${path}/moveIn/${checklist.items[0]._id}/photo`, photo())
    ;({ checklist } = await ok('manager', 'PUT', `${path}/move-in`, { items: checklist.items.map((i) => ({ _id: i._id, name: i.name, count: i.count, condition: i.moveIn.condition, note: '' })), finish: true }))
    assert.deepEqual(checklist.items.map((i) => i.moveIn.hasPhoto), [true, false, false], 'saving keeps the photo')

    // The resident says what is wrong, it is corrected, and only the corrected list can be agreed to.
    const shown = (await ok('ravi', 'GET', '/checklists/me')).checklist.moveInDone.at
    await ok('ravi', 'POST', '/checklists/me/answer', { agree: false, note: 'Chair is broken', shownAt: shown })
    const ask = (list, condition) => list.items.map((i) => ({ _id: i._id, name: i.name, count: i.count, condition: i.name === 'Chair' ? condition : i.moveIn.condition, note: '' }))
    await ok('manager', 'PUT', `${path}/move-in`, { items: ask(checklist, 'DAMAGED') })
    assert.equal(await status('ravi', 'POST', '/checklists/me/answer', { agree: true, shownAt: shown }), 409)
    const now = (await ok('ravi', 'GET', '/checklists/me')).checklist
    assert.ok((await ok('ravi', 'POST', '/checklists/me/answer', { agree: true, shownAt: now.moveInDone.at })).checklist.agreedAt)
    assert.equal(await status('manager', 'PUT', `${path}/move-in`, { items: ask(checklist, 'GOOD') }), 409)
    assert.equal(await status('manager', 'POST', `${path}/moveIn/${now.items[0]._id}/photo`, photo()), 409)

    const out = now.items.map((i) => ({ _id: i._id, condition: i.name === 'Fan' ? 'DAMAGED' : 'GOOD', note: '', cut: i.name === 'Fan' ? 700 : 0 }))
    assert.equal(await status('manager', 'PUT', `${path}/move-out`, { items: out, finish: true }), 409, 'not while they live here')
    await models.Tenant.updateOne({ _id: ids.raviTenant }, { status: 'NOTICE_PERIOD' })
    await ok('manager', 'PUT', `${path}/move-out`, { items: out })
    assert.equal((await ok('ravi', 'GET', '/checklists/me')).checklist.cuts, 0, 'cuts are shown once finished')
    assert.equal((await ok('manager', 'PUT', `${path}/move-out`, { items: out, finish: true })).checklist.cuts, 700)
    assert.equal((await ok('ravi', 'GET', '/checklists/me')).checklist.items[0].moveOut.cut, 700)
    assert.equal((await call('ravi', 'GET', `${path}/moveIn/${now.items[0]._id}/photo`)).type, 'image/png')
    assert.equal(await status('sita', 'GET', `${path}/moveIn/${now.items[0]._id}/photo`), 404)
  })

  it('adds residents from Excel: shows the mistakes, saves the rest, once', async () => {
    const { Tenant, RentDue, Deposit } = models
    const row = (line, bed, more) => ({ line, room: 'Room 201', bed, name: `Guest ${line}`, phone: 9711100000 + line, gender: 'F', moveInDate: '01/11/2026', monthlyRent: '7,000', ...more })
    const rows = [
      row(2, 'a', { security: 5000, securityAgreed: 7000, securityMethod: 'upi', billsFrom: '11/2026' }),
      row(3, 'A'), row(4, 'B', { phone: 9711100002 }), row(5, 'Z'), { ...row(6, 'A'), room: 999 }, { ...row(7, 'A'), room: 101 },
      row(8, 'B', { moveInDate: '11/25/2026' }), row(9, 'C'),
    ]
    const before = await Tenant.countDocuments()
    const checked = await ok('owner', 'POST', '/allocations/import/check', { propertyId: ids.a, rows })
    assert.deepEqual(checked.rows.filter((r) => r.ok).map((r) => r.line), [2, 9])
    const why = Object.fromEntries(checked.rows.map((r) => [r.line, r.problems.join(' ')]))
    for (const [line, words] of [[3, /same bed/], [4, /same mobile/], [5, /no bed/], [6, /not in this property/], [7, /occupied/], [8, /Shifted on/]]) assert.match(why[line], words)
    assert.equal(await Tenant.countDocuments(), before, 'checking saves nothing')

    const saved = await ok('owner', 'POST', '/allocations/import', { propertyId: ids.a, rows })
    assert.deepEqual(saved.rows.filter((r) => r.ok).map((r) => r.line), [2, 9])
    const first = await Tenant.findOne({ phone: '9711100002' })
    assert.deepEqual([first.name, first.gender], ['Guest 2', 'FEMALE'])
    assert.ok(await RentDue.countDocuments({ tenant: first._id, billingMonth: '2026-11', amount: 7000 }))
    assert.deepEqual((({ amount, agreedAmount, method }) => [amount, agreedAmount, method])(await Deposit.findOne({ tenant: first._id })), [5000, 7000, 'UPI'])
    const total = await Tenant.countDocuments()
    assert.equal((await ok('owner', 'POST', '/allocations/import', { propertyId: ids.a, rows })).rows.filter((r) => r.ok).length, 0, 'sending it again adds nobody')
    assert.equal(await Tenant.countDocuments(), total)

    for (const person of ['manager', 'ravi']) assert.equal(await status(person, 'POST', '/allocations/import/check', { propertyId: ids.a, rows }), 403)
    assert.ok([403, 404].includes(await status('stranger', 'POST', '/allocations/import', { propertyId: ids.a, rows })))
  })
})
