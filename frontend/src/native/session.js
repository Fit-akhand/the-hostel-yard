import { SecureStorage } from '@aparajita/capacitor-secure-storage'

// The app's sign-in token, kept in the iPhone Keychain or Android Keystore. Never used in a browser.
const KEY = 'session-token'
let cached

export const getToken = async () => {
  if (cached === undefined) cached = await SecureStorage.getItem(KEY).catch(() => null)
  return cached
}

export const saveToken = async (token) => {
  cached = token || null
  if (token) await SecureStorage.setItem(KEY, token)
  else await SecureStorage.removeItem(KEY)
}
