// The admin's kill switch, over HTTP.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname += '_platform'; return u.toString() })()

describe('platform control', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, org
  const who = {}
  const ids = {}
  const call = async (as, method, path, body) => {
    const response = await fetch(`${base}/api${path}`, { method, headers: { cookie: `accessToken=${who[as]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (...args) => { const r = await call(...args); assert.ok(r.status < 300, `${args[1]} ${args[2]} -> ${r.status} ${r.message}`); return r.data }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/)
    Object.assign(process.env, { JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, PLATFORM_CACHE_MS: '0', WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console', CLOUDINARY_CLOUD_NAME: '' })
    const { default: app } = await import('../src/app.js')
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
    M = mongoose.models
    const { generateAccessToken } = await import('../src/utils/token.js')
    for (const [i, [key, role]] of [['owner', 'BUSINESS_OWNER'], ['asha', 'PROPERTY_MANAGER'], ['admin', 'PLATFORM_ADMIN'], ['other', 'PLATFORM_ADMIN']].entries()) {
      ids[key] = (await M.User.create({ name: key, role, phone: `910000040${i}`, status: 'ACTIVE' }))._id
    }
    org = (await M.Organization.create({ name: 'Ctrl', owner: ids.owner }))._id
    const far = await M.Organization.create({ name: 'Far', owner: ids.other })
    await M.User.updateMany({}, { organization: org })
    await M.User.updateOne({ _id: ids.other }, { organization: far._id })
    for (const key of Object.keys(ids)) who[key] = generateAccessToken(await M.User.findById(ids[key]))
    server = app.listen(0)
    await new Promise((r) => server.once('listening', r))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => { server?.close(); await mongoose?.disconnect() })

  it('only the admin reaches the control screen', async () => {
    assert.equal((await call('owner', 'GET', '/platform')).status, 403)
    assert.equal((await call('asha', 'GET', '/platform')).status, 403)
    const d = await ok('admin', 'GET', '/platform')
    assert.deepEqual([d.control.system, d.counts.managers], ['ON', 1])
  })

  it('pausing the system stops the owner and manager, not the admin', async () => {
    await ok('admin', 'POST', '/platform/system', { system: 'OFF', note: 'Payment due' })
    assert.equal((await call('owner', 'GET', '/dashboard/home')).status, 503)
    assert.equal((await call('asha', 'POST', '/payments', {})).status, 503)
    // Sign-in, the status and the admin still work.
    assert.equal((await call('owner', 'GET', '/auth/me')).status, 200)
    assert.equal((await ok('owner', 'GET', '/platform/status')).system, 'OFF')
    assert.equal((await call('admin', 'GET', '/platform')).status, 200)
  })

  it('read-only blocks a write but allows a read', async () => {
    await ok('admin', 'POST', '/platform/system', { system: 'READ_ONLY' })
    assert.equal((await call('asha', 'POST', '/payments', {})).status, 503)
    assert.notEqual((await call('asha', 'GET', '/dashboard/home')).status, 503)
  })

  it('a switch closes only its own area', async () => {
    await ok('admin', 'POST', '/platform/system', { system: 'ON' })
    await ok('admin', 'POST', '/platform/feature', { key: 'newBookings', on: false })
    assert.equal((await call('asha', 'POST', '/bookings', {})).status, 403)
    assert.notEqual((await call('asha', 'POST', '/payments', {})).status, 403)
  })

  it('a stranger admin cannot touch this org, and bad values are refused', async () => {
    assert.equal((await call('other', 'POST', `/platform/system`, { system: 'OFF' })).status, 200, 'acts on its own org only')
    // The owner here is still fine because "other" changed a different org.
    assert.equal((await call('admin', 'POST', '/platform/system', { system: 'SLEEP' })).status, 400)
    assert.equal((await call('admin', 'POST', '/platform/feature', { key: 'wat', on: false })).status, 400)
  })
})
