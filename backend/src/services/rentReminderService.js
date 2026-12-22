// Rent reminders sent by hand: the owner or a manager picks who, and each person gets one message a day at most,
// counting the automatic ones. The wording is the same as the daily reminder's.
import Allocation from '../models/Allocation.js'
import MessageLog from '../models/MessageLog.js'
import Notification from '../models/Notification.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import '../models/Bed.js'
import '../models/Property.js'
import '../models/Room.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { CHANNELS } from '../messaging/messenger.js'
import { deliver, getSettings } from '../messaging/deliveryService.js'
import { dayRange } from '../utils/moneyDates.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, createError } from './access.js'
import { createNotifications } from './notificationService.js'

export const AT_ONCE = 25
const TYPES = ['RENT_REMINDER', 'RENT_OVERDUE']
const DAY_MS = 24 * 60 * 60 * 1000
const id = (value) => String(value?._id || value)

const externalOn = (settings) => CHANNELS.filter((c) => settings.channels?.[c.toLowerCase()])

// Who has been reminded today: { reminded: ids of residents, inApp: ids of accounts, tries: resident id -> failed tries }.
// An in-app note alone counts only when no other channel is on, so a failed WhatsApp can be tried again.
const remindedToday = async ({ organization, settings, now = new Date(), byHand = false }) => {
  const since = { $gte: dayRange(todayInIndia(now)).start }
  const [logs, notes] = await Promise.all([
    MessageLog.find({ organization, type: { $in: TYPES }, createdAt: since, ...(byHand ? { dedupeKey: /^rent-hand:/ } : {}) }).select('tenant status').lean(),
    Notification.find({ organization, type: { $in: TYPES }, createdAt: since, ...(byHand ? { 'data.byHand': true } : {}) }).select('recipient').lean(),
  ])
  const inApp = new Set(notes.map((n) => id(n.recipient)))
  const reminded = new Set(logs.filter((l) => l.status === 'SENT').map((l) => id(l.tenant)))
  if (!externalOn(settings).length && inApp.size) {
    for (const t of await Tenant.find({ organization, user: { $in: [...inApp] } }).select('_id').lean()) reminded.add(id(t))
  }
  const tries = new Map()
  for (const log of logs) if (log.status !== 'SENT') tries.set(id(log.tenant), (tries.get(id(log.tenant)) || 0) + 1)
  return { reminded, inApp, tries }
}

// For the daily job: residents someone already reminded by hand today.
export const remindedByHand = async (organization, settings, now) => (await remindedToday({ organization, settings, now, byHand: true })).reminded

// One line per resident who owes: the late bills together, or else the next one coming.
const owing = async ({ user, propertyId, tenantIds }) => {
  const mine = (await accessiblePropertyIds(user, PERMISSIONS.COLLECT_RENT)).map(String)
  if (!mine.length || (propertyId && !mine.includes(String(propertyId)))) throw createError('You do not have permission to send rent reminders.', 403)
  const { organization } = user
  const settings = await getSettings(organization)
  const dues = await RentDue.find({
    organization, property: { $in: propertyId ? [propertyId] : mine }, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] },
    ...(tenantIds ? { tenant: { $in: tenantIds } } : {}),
  }).sort({ dueDate: 1 }).populate('property', 'name').lean()
  const who = { $in: [...new Set(dues.map((d) => id(d.tenant)))] }

  const [tenants, waiting, stays, sent] = await Promise.all([
    Tenant.find({ _id: who, status: { $ne: 'LEFT' } }).select('name phone email user').lean(),
    Payment.distinct('tenant', { organization, tenant: who, status: 'PENDING' }),
    Allocation.find({ organization, tenant: who, status: 'ACTIVE' }).select('tenant room bed').populate('room', 'roomNumber').populate('bed', 'bedNumber').lean(),
    remindedToday({ organization, settings }),
  ])
  const places = new Map(stays.filter((s) => s.room && s.bed).map((s) => [id(s.tenant), `Room ${s.room.roomNumber} · Bed ${s.bed.bedNumber}`]))
  const toVerify = new Set(waiting.map(String))
  const today = todayInIndia()

  const people = tenants.map((tenant) => {
    const bills = dues.filter((d) => id(d.tenant) === id(tenant) && d.amount > (d.paidAmount || 0))
      .map((d) => ({ ...d, days: Math.round((new Date(todayInIndia(new Date(d.dueDate))) - new Date(today)) / DAY_MS) }))
    if (!bills.length) return null
    const late = bills.filter((b) => b.days < 0)
    const chosen = late.length ? late : [bills[0]]
    return {
      tenant, first: chosen[0], days: chosen[0].days,
      balance: chosen.reduce((sum, b) => sum + b.amount - (b.paidAmount || 0), 0),
      months: [...new Set(chosen.map((b) => b.billingMonth))].sort(),
      place: places.get(id(tenant)) || null,
      state: toVerify.has(id(tenant)) ? 'TO_VERIFY' : sent.reminded.has(id(tenant)) ? 'REMINDED' : 'READY',
    }
  }).filter(Boolean).sort((a, b) => a.days - b.days || a.tenant.name.localeCompare(b.tenant.name))
  return { people, settings, sent }
}

export const listToRemind = async ({ user, propertyId }) => {
  const { people, settings } = await owing({ user, propertyId })
  return {
    on: settings.rent?.enabled !== false,
    channels: externalOn(settings), inApp: settings.channels?.inApp !== false, atOnce: AT_ONCE,
    people: people.map((p) => ({
      _id: p.tenant._id, name: p.tenant.name, place: p.place, property: p.first.property?.name,
      balance: p.balance, months: p.months, days: p.days, state: p.state, hasAccount: Boolean(p.tenant.user),
    })),
  }
}

// Sends to the chosen residents. Whoever has paid, been reminded or reported a payment meanwhile is left out.
export const sendReminders = async ({ user, tenantIds }) => {
  const { people, settings, sent } = await owing({ user, tenantIds })
  if (settings.rent?.enabled === false) throw createError('Rent reminders are switched off in Settings.', 409)
  const { organization } = user
  const day = todayInIndia()

  const remind = async (p) => {
    const { tenant, first, days } = p
    if (p.state !== 'READY') return { _id: tenant._id, name: tenant.name, result: p.state }
    const type = days < 0 ? 'RENT_OVERDUE' : 'RENT_REMINDER'
    const month = p.months.join(', ')
    const results = await deliver({
      organization, property: first.property?._id, tenant: tenant._id, user: tenant.user || null, type,
      vars: { name: tenant.name.split(' ')[0], property: first.property?.name || 'your PG', billingMonth: month, balance: p.balance, dueDate: first.dueDate, daysLeft: days, daysOverdue: -days },
      // Two clicks at once share this key; a try after a failed one gets a new key.
      to: { phone: tenant.phone, email: tenant.email }, dedupeKey: `rent-hand:${tenant._id}:${day}:${sent.tries.get(id(tenant)) || 0}`,
    })
    let inApp = false
    if (settings.channels?.inApp !== false && tenant.user) {
      inApp = true
      if (!sent.inApp.has(id(tenant.user))) {
        await createNotifications({
          recipients: [tenant.user], organization, property: first.property?._id, type, createdBy: user._id,
          title: days < 0 ? 'Rent overdue' : 'Rent reminder',
          message: `Your rent of ₹${p.balance} for ${month} is ${days < 0 ? `${-days} day(s) overdue` : days ? `due in ${days} day(s)` : 'due today'}.`,
          data: { dueId: first._id, byHand: true },
        })
      }
    }
    const reached = results.some((r) => r.status === 'SENT')
    return { _id: tenant._id, name: tenant.name, result: reached ? 'SENT' : inApp ? 'APP_ONLY' : 'FAILED', error: reached ? null : results.find((r) => r.error)?.error || null }
  }

  const results = []
  for (let i = 0; i < people.length; i += 5) results.push(...(await Promise.all(people.slice(i, i + 5).map(remind))))
  return { results }
}
