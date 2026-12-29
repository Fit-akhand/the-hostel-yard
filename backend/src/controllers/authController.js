import { endSession, renewSession } from '../services/sessionService.js'
import { ACCESS_MS } from '../utils/token.js'
import {
  setupBusinessOwner,
  verifyBusinessOwnerSetup,
  loginUser,
  demoLogin as demoLoginService,
  DEMO_SESSION_MS,
  forgotPassword as forgotPasswordService,
  resetPassword as resetPasswordService,
} from '../services/authService.js'
import { isAppSignIn } from '../utils/appClient.js'

export const setupOwner = async (req, res, next) => {
  try {
    const result = await setupBusinessOwner(req.body)

    res.status(200).json({
      success: true,
      message: result.message,
      data: {
        verificationId: result.verificationId,
        expiresIn: result.expiresIn,
      },
    })
  } catch (error) {
    next(error)
  }
}

export const verifyOwnerSetup = async (req, res, next) => {
  try {
    const result = await verifyBusinessOwnerSetup(req.body)

    res.status(201).json({
      success: true,
      message: 'Business Owner account created successfully.',
      data: result,
    })
  } catch (error) {
    next(error)
  }
}

const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
})
// The refresh cookie is sent only to the sign-in addresses.
const REFRESH_PATH = '/api/auth'

const setSessionCookies = (res, { accessToken, refreshToken, refreshMs }) => {
  res.cookie('accessToken', accessToken, { ...cookieOptions(), maxAge: Math.min(ACCESS_MS, refreshMs) })
  if (refreshToken) res.cookie('refreshToken', refreshToken, { ...cookieOptions(), path: REFRESH_PATH, maxAge: refreshMs })
}

const clearSessionCookies = (res) => {
  res.clearCookie('accessToken', cookieOptions())
  res.clearCookie('refreshToken', { ...cookieOptions(), path: REFRESH_PATH })
}

export const login = async (req, res, next) => {
  try {
    // Wrong ID or password only says so. There is no waiting time, and people can try again at once.
    const result = await loginUser({ ...req.body, app: isAppSignIn(req) })

    const app = isAppSignIn(req)
    if (!app) setSessionCookies(res, result)

    res.status(200).json({
      success: true,
      message: 'Login successful.',
      data: {
        user: result.user,
        ...(app ? { token: result.accessToken, refreshToken: result.refreshToken } : {}),
      },
    })
  } catch (error) {
    next(error)
  }
}

import { controlFor } from '../services/platformService.js'
import User from '../models/User.js'
import Tenant from '../models/Tenant.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'

// What a manager may do, across their properties, so the menus and buttons show only that.
// Each request is still checked against the one property it is about.
const managerPermissions = async (user) => {
  if (user.role !== 'PROPERTY_MANAGER' || user.isMaintenance) return undefined
  const rows = await PropertyManagerAssignment.find({ manager: user._id, status: 'ACTIVE' }).select('permissions').lean()
  return [...new Set(rows.flatMap((r) => r.permissions || []))]
}

const serializeUser = (user) => ({
  id: user._id,
  name: user.name,
  phone: user.phone,
  email: user.email,
  role: user.role,
  organization: user.organization,
  profilePhoto: user.profilePhoto,
  isPhoneVerified: user.isPhoneVerified,
  isEmailVerified: user.isEmailVerified,
  status: user.status,
  isDemo: Boolean(user.isDemo),
  ...(user.isMaintenance ? { isMaintenance: true, viewingAs: user.viewingAs, maintenanceName: user.maintenanceName } : {}),
})

export const getMe = async (req, res, next) => {
  try {
    // So the app can show the paused screen and hide what is switched off. The admin runs above all this.
    const platform = req.user.role === 'PLATFORM_ADMIN' || req.user.isDemo ? undefined : await controlFor(req.user.organization)
    res.status(200).json({
      success: true,
      data: {
        user: { ...serializeUser(req.user), permissions: await managerPermissions(req.user), ...(platform ? { platform } : {}) },
      },
    })
  } catch (error) {
    next(error)
  }
}

export const updateMe = async (req, res, next) => {
  try {
    if (req.user.isMaintenance) {
      return res.status(403).json({ success: false, message: 'Maintenance access is view-only.' })
    }
    // A resident's name and mobile number are written from their ID by the team, so only the team changes them.
    if (req.user.role === 'TENANT') {
      return res.status(403).json({ success: false, message: 'Your name and mobile number are taken from your ID. Ask the property team to change them.' })
    }
    const name = String(req.body.name || '').trim()
    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { name } },
      { new: true, runValidators: true }
    )
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Account not found.' })
    }
    if (updated.role === 'TENANT') {
      await Tenant.updateMany({ user: updated._id }, { $set: { name } })
    }
    res.status(200).json({
      success: true,
      message: 'Profile updated.',
      data: { user: serializeUser(updated) },
    })
  } catch (error) {
    next(error)
  }
}

// Exchanges the refresh token for a new access token (and the next refresh token).
export const refresh = async (req, res, next) => {
  const app = isAppSignIn(req)
  try {
    const result = await renewSession(app ? req.body?.refreshToken : req.cookies?.refreshToken)
    if (!app) setSessionCookies(res, result)
    res.status(200).json({
      success: true,
      data: app ? { token: result.accessToken, ...(result.refreshToken ? { refreshToken: result.refreshToken } : {}) } : {},
    })
  } catch (error) {
    if (error.statusCode === 401 && !app) clearSessionCookies(res)
    next(error)
  }
}

export const logout = async (req, res, next) => {
  try {
    await endSession(isAppSignIn(req) ? req.body?.refreshToken : req.cookies?.refreshToken)
    clearSessionCookies(res)

    res.status(200).json({
      success: true,
      message: 'Logout successful.',
    })
  } catch (error) {
    next(error)
  }
}

export const ownerTest = async (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Business Owner authorization successful.',
    data: {
      userId: req.user._id,
      role: req.user.role,
      organization: req.user.organization,
    },
  })
}

export const forgotPassword = async (
  req,
  res,
  next
) => {
  try {
    await forgotPasswordService({
      email: req.body.email,
    })

    // Always the same answer, whether the email belongs to an account or not. The link itself only ever
    // goes to the account's email address.
    res.status(200).json({
      success: true,
      message:
        'If an account exists with this email, a password reset link has been sent.',
    })
  } catch (error) {
    next(error)
  }
}

export const resetPassword =
  async (req, res, next) => {
    try {
      await resetPasswordService({
        token: req.body.token,
        password: req.body.password,
      })

      res.status(200).json({
        success: true,
        message:
          'Password reset successfully. Please login again.',
      })
    } catch (error) {
      next(error)
    }
  }
export const demoLogin = async (req, res, next) => {
  try {
    const result = await demoLoginService(req.body)

    const app = isAppSignIn(req)
    if (!app) {
      // A guest visit has no refresh token, and drops any left from an earlier sign-in.
      clearSessionCookies(res)
      res.cookie('accessToken', result.accessToken, { ...cookieOptions(), maxAge: DEMO_SESSION_MS })
    }

    res.status(200).json({
      success: true,
      message: 'Signed in as a demo guest.',
      data: {
        user: result.user,
        ...(app ? { token: result.accessToken } : {}),
      },
    })
  } catch (error) {
    next(error)
  }
}
