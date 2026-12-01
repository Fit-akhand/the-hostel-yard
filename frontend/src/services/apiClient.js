import axios from 'axios'
import { API_URL } from '../config/api'
import { asArray } from '../utils/collections'
import { getViewAs } from '../utils/viewAs'
import { isApp } from '../native/platform'
import { clearTokens, getRefreshToken, getToken, saveRefreshToken, saveToken } from '../native/session'

export { asArray }

export class ApiError extends Error {
  constructor({ message, status, errors, data }) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.errors = errors || []
    this.data = data
  }
}

export const apiClient = axios.create({
  baseURL: API_URL,
  // The browser signs in with a cookie; the phone apps with a token.
  withCredentials: !isApp,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
    ...(isApp ? { 'X-Client': 'app' } : {}),
  },
})

if (isApp) {
  apiClient.interceptors.request.use(async (config) => {
    const token = await getToken()
    // Only our own server is ever given the token.
    const url = String(config.url || '')
    if (token && (!/^[a-z]+:/i.test(url) || url.startsWith(`${API_URL}/`))) config.headers.Authorization = `Bearer ${token}`
    return config
  })
}

// Used only by the maintenance view; the server ignores it for anyone else.
apiClient.interceptors.request.use((config) => {
  const viewAs = getViewAs()
  if (viewAs) config.headers['X-View-As'] = viewAs
  return config
})

let onUnauthorized = null

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn
}

// ── Staying signed in ────────────────────────────────
// The access token lasts 15 minutes. It is renewed with the refresh token, which the server replaces each time.
// These addresses never need renewing.
const NO_RENEW = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/demo', '/auth/forgot-password', '/auth/reset-password', '/auth/setup-owner', '/auth/verify-setup']
const RENEW_AFTER_MS = 10 * 60 * 1000
let renewing = null
let renewedAt = 0

// 'renewed', 'ended' (the sign-in is over) or 'failed' (for example, no network).
const renew = async () => {
  try {
    const body = isApp ? { refreshToken: await getRefreshToken() } : {}
    const response = await apiClient.post('/auth/refresh', body)
    if (isApp) {
      const { token, refreshToken } = response.data.data
      await saveToken(token)
      if (refreshToken) await saveRefreshToken(refreshToken)
    }
    renewedAt = Date.now()
    return 'renewed'
  } catch (error) {
    return error.status === 401 || error.status === 400 ? 'ended' : 'failed'
  }
}

// One renewal at a time, across tabs where the browser allows it.
export const refreshSession = () => {
  if (!renewing) {
    const run = navigator.locks ? navigator.locks.request('thy-sign-in', renew) : renew()
    renewing = Promise.resolve(run).finally(() => { renewing = null })
  }
  return renewing
}

export const markSignedIn = () => { renewedAt = Date.now() }

// Photos and file links cannot renew by themselves, so the token is renewed before it runs out.
export const keepSessionFresh = () => {
  if (document.visibilityState === 'visible' && Date.now() - renewedAt > RENEW_AFTER_MS) refreshSession()
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config
    if (error.response?.status === 401 && config && !config.renewed && !NO_RENEW.some((path) => String(config.url || '').includes(path))) {
      const outcome = await refreshSession()
      if (outcome === 'renewed') return apiClient({ ...config, renewed: true })
      if (outcome === 'failed') return Promise.reject(new ApiError({ message: 'Could not reach the server. Try again.', status: 0 }))
    }
    const status = error.response?.status
    const payload = error.response?.data
    const message =
      payload?.message || error.message || 'Unable to complete this request.'
    const errors = payload?.errors

    if (status === 401 && typeof onUnauthorized === 'function') {
      const url = String(error.config?.url || '')
      if (!url.includes('/auth/login') && !url.includes('/auth/refresh')) {
        if (isApp) clearTokens().catch(() => {})
        onUnauthorized()
      }
    }

    return Promise.reject(
      new ApiError({
        message,
        status,
        errors,
        data: payload,
      })
    )
  }
)

export function unwrap(response) {
  return response.data
}

/**
 * Reconstruct pick keys when a caller accidentally spreads a string
 * (`...'properties'` → 'p','r','o',...). Real one-character keys are not used.
 */
export function normalizePickKeys(keys) {
  if (!keys?.length) return []
  if (keys.length === 1 && Array.isArray(keys[0])) {
    return keys[0].filter((key) => typeof key === 'string' && key.length)
  }
  if (keys.length > 2 && keys.every((key) => typeof key === 'string' && key.length === 1)) {
    return [keys.join('')]
  }
  return keys.filter((key) => typeof key === 'string' && key.length > 0)
}

export function pickData(payload, ...keys) {
  if (!payload) return null
  const resolved = normalizePickKeys(keys)
  const envelope = payload.data

  if (envelope != null && resolved.length) {
    if (typeof envelope === 'object' && !Array.isArray(envelope)) {
      for (const key of resolved) {
        if (envelope[key] !== undefined) return envelope[key]
      }
    }
  }

  for (const key of resolved) {
    if (payload[key] !== undefined) return payload[key]
  }

  if (!resolved.length) {
    return envelope !== undefined ? envelope : payload
  }

  return envelope !== undefined ? envelope : payload
}

export function pickList(payload, ...keys) {
  const resolved = normalizePickKeys(keys)
  return asArray(pickData(payload, ...resolved), ...resolved)
}

export function fieldErrors(error) {
  const map = {}
  const items = Array.isArray(error?.errors) ? error.errors : []
  for (const item of items) {
    if (item?.field) map[item.field] = item.message
  }
  return map
}
