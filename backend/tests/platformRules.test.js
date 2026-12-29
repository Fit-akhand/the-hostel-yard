import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { gate, bookingsClosed, fullControl, SYSTEM } from '../src/utils/platformRules.js'

const g = (control, method, path, role = 'PROPERTY_MANAGER') => gate({ control, method, path, role })

describe('platform gate', () => {
  it('lets everything through when the system is on', () => {
    assert.equal(g({ system: 'ON' }, 'POST', '/api/payments'), null)
    assert.equal(g(null, 'GET', '/api/dashboard/home'), null)
  })

  it('pauses everyone but the admin when off', () => {
    const off = { system: 'OFF' }
    assert.equal(g(off, 'GET', '/api/dashboard').status, 503)
    assert.equal(g(off, 'POST', '/api/payments').status, 503)
    assert.equal(gate({ control: off, method: 'GET', path: '/api/dashboard', role: 'PLATFORM_ADMIN' }), null)
  })

  it('keeps sign-in and the status open even when off', () => {
    const off = { system: 'OFF' }
    for (const p of ['/api/auth/me', '/api/auth/login', '/api/auth/logout', '/api/auth/refresh', '/api/platform/status', '/api/health']) {
      assert.equal(g(off, 'GET', p), null, p)
      assert.equal(g(off, 'POST', p), null, p)
    }
  })

  it('read-only blocks writes but allows reads', () => {
    const ro = { system: 'READ_ONLY' }
    assert.equal(g(ro, 'GET', '/api/payments'), null)
    assert.equal(g(ro, 'POST', '/api/payments').status, 503)
    assert.equal(g(ro, 'PATCH', '/api/expenses/1').status, 503)
  })

  it('a switched-off feature blocks only its own writes', () => {
    const c = { system: 'ON', features: { newBookings: false } }
    assert.equal(g(c, 'POST', '/api/bookings').status, 403)
    assert.equal(g(c, 'POST', '/api/reservations/1/approve').status, 403)
    assert.equal(g(c, 'GET', '/api/bookings'), null, 'reads still work')
    assert.equal(g(c, 'POST', '/api/payments'), null, 'other areas untouched')
  })

  it('online payments switch blocks the gateway', () => {
    const c = { features: { onlinePayments: false } }
    assert.equal(g(c, 'POST', '/api/gateway/order').status, 403)
    assert.equal(g({ features: { onlinePayments: true } }, 'POST', '/api/gateway/order'), null)
  })

  it('treats a missing switch as on, and fills defaults', () => {
    assert.deepEqual(fullControl(null), { system: 'ON', features: { newBookings: true, onlinePayments: true } })
    assert.equal(fullControl({ system: 'NONSENSE' }).system, SYSTEM.ON)
  })

  it('knows when outside bookings are closed', () => {
    assert.equal(bookingsClosed({ system: 'OFF' }), true)
    assert.equal(bookingsClosed({ features: { newBookings: false } }), true)
    assert.equal(bookingsClosed({ system: 'ON' }), false)
  })
})
