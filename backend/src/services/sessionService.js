import crypto from 'node:crypto'

import Session from '../models/Session.js'
import User from '../models/User.js'
import { generateAccessToken, SESSION_IDLE_MS, sessionFor } from '../utils/token.js'

// Two tabs may renew at the same moment: a token replaced this recently is still answered.
const GRACE_MS = 60 * 1000
const KEEP_USED = 50

const fingerprint = (secret) => crypto.createHash('sha256').update(secret).digest('hex')
const newSecret = () => crypto.randomBytes(32).toString('base64url')
const ended = () => Object.assign(new Error('Your session has ended. Please sign in again.'), { statusCode: 401 })
const read = (token) => /^([a-f\d]{24})\.([A-Za-z0-9_-]{20,100})$/i.exec(String(token || ''))

export const startSession = async (user, { rememberMe = false, app = false } = {}) => {
  const secret = newSecret()
  const { ms } = sessionFor(rememberMe)
  const session = await Session.create({
    user: user._id, tokenHash: fingerprint(secret), tokenVersion: user.tokenVersion || 0, rememberMe, app, expiresAt: new Date(Date.now() + ms),
  })
  return { accessToken: generateAccessToken(user, session._id), refreshToken: `${session._id}.${secret}`, refreshMs: ms }
}

// Exchanges a refresh token for a new pair and extends the 2-day inactivity window.
export const renewSession = async (token) => {
  const match = read(token)
  if (!match) throw ended()
  const [, id, secret] = match
  const hash = fingerprint(secret)
  const session = await Session.findById(id)
  if (!session || session.revokedAt || session.expiresAt <= new Date()) throw ended()

  const user = await User.findById(session.user)
  if (!user || user.status !== 'ACTIVE' || (user.tokenVersion || 0) !== session.tokenVersion) {
    await Session.updateOne({ _id: session._id }, { revokedAt: new Date() })
    throw ended()
  }
  const nextExpiry = new Date(Date.now() + SESSION_IDLE_MS)

  if (session.tokenHash === hash) {
    const next = newSecret()
    const rotated = await Session.findOneAndUpdate(
      { _id: session._id, tokenHash: hash, revokedAt: null },
      { $set: { tokenHash: fingerprint(next), rotatedAt: new Date(), expiresAt: nextExpiry }, $push: { usedHashes: { $each: [hash], $slice: -KEEP_USED } } },
      { returnDocument: 'after' }
    )
    if (rotated) return { user, accessToken: generateAccessToken(user, session._id), refreshToken: `${session._id}.${next}`, refreshMs: SESSION_IDLE_MS }
    // Another request renewed it a moment ago.
    return { user, accessToken: generateAccessToken(user, session._id), refreshToken: null, refreshMs: SESSION_IDLE_MS }
  }

  const used = session.usedHashes.indexOf(hash)
  if (used !== -1) {
    const justReplaced = used === session.usedHashes.length - 1 && Date.now() - session.rotatedAt.getTime() < GRACE_MS
    if (justReplaced) return { user, accessToken: generateAccessToken(user, session._id), refreshToken: null, refreshMs: SESSION_IDLE_MS }
    // An old token came back: someone else may hold it, so this sign-in ends for everyone.
    await Session.updateOne({ _id: session._id }, { revokedAt: new Date() })
  }
  throw ended()
}

// Signing out. Needs the secret, so knowing a session's number is not enough to end it.
export const endSession = async (token) => {
  const match = read(token)
  if (!match) return
  const hash = fingerprint(match[2])
  await Session.updateOne({ _id: match[1], $or: [{ tokenHash: hash }, { usedHashes: hash }] }, { revokedAt: new Date() })
}

export const sessionIsLive = (id) => Session.exists({ _id: id, revokedAt: null, expiresAt: { $gt: new Date() } })
