import jwt from 'jsonwebtoken'

const DAY_MS = 24 * 60 * 60 * 1000

// The access token is short-lived; the sign-in behind it is renewed with a refresh token.
export const ACCESS_MS = 15 * 60 * 1000
// Tokens made before refresh tokens existed carry no version and are no longer accepted.
export const TOKEN_VERSION = 2

// How long a sign-in lasts: one day, or fifteen when the person asked to stay signed in.
export const sessionFor = (rememberMe) => {
  const days = rememberMe ? 15 : 1
  return { expiresIn: `${days}d`, ms: days * DAY_MS }
}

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
