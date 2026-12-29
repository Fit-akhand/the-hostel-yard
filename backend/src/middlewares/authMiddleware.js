import jwt from 'jsonwebtoken'
import User from '../models/User.js'
import { tokenFrom } from '../utils/appClient.js'
import { TOKEN_VERSION } from '../utils/token.js'
import { sessionIsLive } from '../services/sessionService.js'
import { asMaintenance } from '../services/maintenanceService.js'
import { rateLimit } from './rateLimit.js'
import { accountantMayOpen } from '../utils/accountRules.js'
import { controlFor } from '../services/platformService.js'
import { gate } from '../utils/platformRules.js'

// The shared demo is a play area: guests may add, edit and delete made-up data. Only things that reach the
// outside world (sign-in details, messages, uploads, payment gateway, ID checks, jobs) stay closed.
const DEMO_CLOSED = /^\/api\/(auth(?!\/logout)|managers|accountants|staff|notification-settings|finance-settings|gateway|jobs|id-check|documents|document-templates|agreements|public|reservations|deletion-requests)(\/|$)|\/(kyc|photo|proof|bill|deletion-request)(\/|$)/
const demoWriteLimit = rateLimit({ name: 'demo-write', windowMs: 15 * 60 * 1000, max: 150, message: 'Too many changes from this device in the demo. Please wait a few minutes.' })

export const protect = async (req, res, next) => {
  try {
    const token = tokenFrom(req)

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      })
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    )

    // Sign-ins from before refresh tokens, and ones that were signed out, are over.
    if (decoded.v !== TOKEN_VERSION || (decoded.sid && !(await sessionIsLive(decoded.sid)))) {
      return res.status(401).json({
        success: false,
        message: 'Your session has ended. Please sign in again.',
      })
    }

    const user = await User.findById(decoded.userId)

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User no longer exists.',
      })
    }

    // A password reset (or a switched-off account) ends sessions that started before it.
    if ((decoded.tv || 0) !== (user.tokenVersion || 0)) {
      return res.status(401).json({
        success: false,
        message: 'Your session has ended. Please sign in again.',
      })
    }

    if (user.status !== 'ACTIVE') {
      return res.status(403).json({
        success: false,
        message: 'Your account is not active.',
      })
    }

    // The platform admin is above the business and is never stopped by its own paused state.
    if (user.role === 'PLATFORM_ADMIN') {
      req.user = user
      return next()
    }

    // When the business is paused or a feature is switched off, refuse here, in one place. The platform status
    // and sign-in stay open (see platformRules), so people can still see why.
    if (!user.isDemo) {
      const stop = gate({ control: await controlFor(user.organization), method: req.method, path: req.originalUrl, role: user.role })
      if (stop) return res.status(stop.status).json({ success: false, message: stop.message })
    }

    if (user.role === 'MAINTENANCE') {
      const view = await asMaintenance(req, res, user)
      if (!view) return
      req.user = view
      return next()
    }

    // The accountant's sign-in works only for the accounts screens. Everything else is closed here, in one place.
    if (user.role === 'ACCOUNTANT' && !accountantMayOpen(req.originalUrl)) {
      return res.status(403).json({
        success: false,
        message: 'This part of the app is not open to the accountant.',
      })
    }

    // Shared demo guests can play with the made-up data, but not with things that reach the outside world.
    if (user.isDemo && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (DEMO_CLOSED.test(req.originalUrl.split('?')[0])) {
        return res.status(403).json({
          success: false,
          message: 'This part is switched off in the demo. Sign in with your own account to use it.',
        })
      }
      req.user = user
      return demoWriteLimit(req, res, next)
    }

    req.user = user

    next()
  } catch (error) {
    // Only a bad token means "sign in again". When the database does not answer, nobody should be signed out for it.
    if (!(error instanceof jwt.JsonWebTokenError) && error.name !== 'CastError') return next(error)
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired authentication.',
    })
  }
}