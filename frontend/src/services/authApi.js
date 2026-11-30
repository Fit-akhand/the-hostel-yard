import { apiClient, pickData, unwrap } from './apiClient'
import { isApp } from '../native/platform'
import { saveToken } from '../native/session'

const keepToken = async (payload) => {
  if (!isApp) return
  const token = payload?.data?.token
  if (!token) throw new Error('This server cannot sign in the app yet. Update the server first.')
  await saveToken(token)
}

export const authApi = {
  setupOwner: async (body) => {
    const payload = unwrap(await apiClient.post('/auth/setup-owner', body))
    return payload.data || payload
  },

  verifySetup: async (body) =>
    pickData(unwrap(await apiClient.post('/auth/verify-setup', body))),

  login: async (body) => {
    const payload = unwrap(await apiClient.post('/auth/login', body))
    await keepToken(payload)
    return pickData(payload, 'user')
  },

  demo: async (role) => {
    const payload = unwrap(await apiClient.post('/auth/demo', { role }))
    await keepToken(payload)
    return pickData(payload, 'user')
  },

  me: async () => {
    const payload = unwrap(await apiClient.get('/auth/me'))
    return pickData(payload, 'user')
  },

  logout: async () => {
    try {
      return unwrap(await apiClient.post('/auth/logout'))
    } finally {
      // Signed out on this phone even when the server cannot be reached.
      if (isApp) await saveToken(null)
    }
  },

  forgotPassword: async (body) =>
    unwrap(await apiClient.post('/auth/forgot-password', body)),

  resetPassword: async (body) =>
    unwrap(await apiClient.post('/auth/reset-password', body)),
}