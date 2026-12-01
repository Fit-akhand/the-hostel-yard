import { SecureStorage } from '@aparajita/capacitor-secure-storage'

// The app's sign-in tokens, kept in the iPhone Keychain or Android Keystore. Never used in a browser.
const store = (key) => {
  let cached
  return {
    get: async () => {
      if (cached === undefined) cached = await SecureStorage.getItem(key).catch(() => null)
      return cached
    },
    save: async (value) => {
      cached = value || null
      if (value) await SecureStorage.setItem(key, value)
      else await SecureStorage.removeItem(key)
    },
  }
}

const access = store('session-token')
const refresh = store('session-refresh-token')

export const getToken = access.get
export const saveToken = access.save
export const getRefreshToken = refresh.get
export const saveRefreshToken = refresh.save
export const clearTokens = async () => { await Promise.all([access.save(null), refresh.save(null)]) }
