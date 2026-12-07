import jwt from 'jsonwebtoken'

const DAY_MS = 24 * 60 * 60 * 1000
export const SESSION_IDLE_MS = 2 * DAY_MS

// The access token is short-lived; the sign-in behind it is renewed with a refresh token.
export const ACCESS_MS = 15 * 60 * 1000
// Tokens made before refresh tokens existed carry no version and are no longer accepted.
export const TOKEN_VERSION = 2

// Every sign-in lasts 2 days of inactivity and extends by another 2 days whenever renewed.
export const sessionFor = () => ({ expiresIn: '2d', ms: SESSION_IDLE_MS })

export const generateAccessToken = (user, sessionId = null, expiresIn = ACCESS_MS / 1000) =>
  jwt.sign(
    {
      v: TOKEN_VERSION,
      userId: user._id.toString(),
      role: user.role,
      organizationId: user.organization?.toString() || null,
      // Raised when the password is reset or the account is switched off, which ends every older session.
      tv: user.tokenVersion || 0,
      ...(sessionId ? { sid: String(sessionId) } : {}),
    },
    process.env.JWT_SECRET,
    { expiresIn }
  )
