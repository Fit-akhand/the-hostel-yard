// Twilio tells us afterwards whether a WhatsApp or SMS message really reached the phone. Accepting a message says
// nothing about that. The address below goes with every message, so nothing has to be set up at Twilio.
import crypto from 'node:crypto'
import express from 'express'
import MessageLog from '../models/MessageLog.js'

export const REPORT_PATH = '/api/message-reports/twilio'

// Only a public https address can be called back; on a developer's computer there is none.
export const reportUrl = () => {
  const base = String(process.env.FRONTEND_URL || '').trim().replace(/\/$/, '')
  return base.startsWith('https://') ? `${base}${REPORT_PATH}` : null
}

// Twilio signs the address plus every field, in alphabetical order, with the account's secret.
export const signReport = (url, fields, secret) =>
  crypto.createHmac('sha1', secret).update(url + Object.keys(fields).sort().map((k) => k + fields[k]).join('')).digest('base64')

const isFromTwilio = (req) => {
  const secret = process.env.TWILIO_AUTH_TOKEN
  const url = reportUrl()
  if (!secret || !url) return false
  const given = Buffer.from(String(req.headers['x-twilio-signature'] || ''))
  const wanted = Buffer.from(signReport(url, req.body, secret))
  return given.length === wanted.length && crypto.timingSafeEqual(given, wanted)
}

const REASONS = {
  21211: 'This is not a valid phone number.', 21610: 'This person has blocked messages from you.',
  30003: 'The phone is off or out of reach.', 30005: 'This phone number does not exist.', 30006: 'This number cannot receive messages (a landline).',
  30007: 'The phone company stopped the message.', 63003: 'This number is not on WhatsApp.',
  63016: 'WhatsApp needs an approved template for this message.', 63024: 'This number cannot receive WhatsApp messages.',
}
export const reasonFor = (code) => REASONS[code] || `It did not reach the phone${code ? ` (Twilio code ${code})` : ''}.`

// Reports can come in any order: "read" is never put back to "delivered", and a message that arrived never fails.
export const saveReport = async ({ sid, status, code }) => {
  const now = new Date()
  const [allowed, change] = {
    delivered: [{ delivery: { $in: [null, 'FAILED'] } }, { status: 'SENT', delivery: 'DELIVERED', deliveryAt: now, error: null }],
    read: [{}, { status: 'SENT', delivery: 'READ', deliveryAt: now, error: null }],
    undelivered: [{ delivery: null }, { status: 'FAILED', delivery: 'FAILED', deliveryAt: now, error: reasonFor(code) }],
  }[status === 'failed' ? 'undelivered' : status] || []
  if (!change) return true
  // The report can be here before the message itself is written down.
  for (const wait of [0, 500, 1500]) {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
    if (await MessageLog.exists({ providerId: sid })) {
      await MessageLog.updateOne({ providerId: sid, ...allowed }, { $set: change })
      return true
    }
  }
  return false
}

export const reportRouter = express.Router()
reportRouter.post('/', express.urlencoded({ extended: false, limit: '20kb' }), async (req, res, next) => {
  try {
    req.body ||= {}
    if (!isFromTwilio(req)) return res.status(403).json({ success: false, message: 'Not signed by Twilio.' })
    const sid = String(req.body.MessageSid || '')
    if (sid) await saveReport({ sid, status: String(req.body.MessageStatus || ''), code: Number(req.body.ErrorCode) || null })
    return res.status(204).end()
  } catch (error) {
    return next(error)
  }
})
