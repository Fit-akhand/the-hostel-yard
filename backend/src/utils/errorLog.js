import crypto from 'crypto'
import mongoose from 'mongoose'
import ErrorLog from '../models/ErrorLog.js'

// Short and easy to read out on the phone: no 0/O or 1/I.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newCode = () => Array.from(crypto.randomBytes(6), (byte) => LETTERS[byte % LETTERS.length]).join('')

// Record ids stay readable. Anything else that is long can be a sign-in, invitation or pass link, so it goes.
export const safePath = (url) =>
  String(url || '').split('?')[0].split('/')
    .map((part) => (/^[a-f\d]{24}$/i.test(part) || (part.length <= 24 && !/\d{6,}/.test(part)) ? part : '…'))
    .join('/').slice(0, 200)

// Database errors can repeat what was typed: phone numbers, e-mails, quoted values and connection strings.
export const safeText = (value) =>
  String(value || '')
    .replace(/[a-z][a-z+]*:\/\/\S+/gi, '…')
    .replace(/[^\s"'{}:,<>]+@[^\s"'{}:,<>]+/g, '…')
    .replace(/"[^"]*"/g, '"…"')
    .replace(/\d{5,}/g, '…')
    .slice(0, 300)

// Writes the failure to the server log and the database, and gives back its code. Never throws, never waits.
export const logServerError = (error, req) => {
  const code = newCode()
  const entry = {
    code,
    organization: req?.user?.organization || null,
    role: req?.user?.role || null,
    method: req?.method,
    path: safePath(req?.originalUrl),
    name: String(error?.name || 'Error').slice(0, 80),
    message: safeText(error?.message),
  }
  // Only the file and line of each step: the first lines of a stack repeat the message.
  const stack = String(error?.stack || '').split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 8).map((line) => line.trim())
  console.error('[error]', JSON.stringify({ ...entry, stack }))
  if (mongoose.connection.readyState === 1) {
    ErrorLog.create(entry).catch((e) => console.error('[error] could not be saved:', safeText(e.message)))
  }
  return code
}
