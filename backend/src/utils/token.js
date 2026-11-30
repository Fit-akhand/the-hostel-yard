import jwt from 'jsonwebtoken'

const DAY_MS = 24 * 60 * 60 * 1000

// How long a sign-in lasts: one day, or fifteen when the person asked to stay signed in.
export const sessionFor = (rememberMe) => {
  const days = rememberMe ? 15 : 1
  return { expiresIn: `${days}d`, ms: days * DAY_MS }
}

export const generateAccessToken = (
  user,
  expiresIn = sessionFor(false).expiresIn
) => {
  return jwt.sign(
    {
      userId: user._id.toString(),
      role: user.role,
      organizationId: user.organization?.toString() || null,
      // Raised when the password is reset or the account is switched off, which ends every older session.
      tv: user.tokenVersion || 0,
    },
    process.env.JWT_SECRET,
    {
      expiresIn,
    }
  )
}