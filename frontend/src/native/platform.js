import { Capacitor } from '@capacitor/core'

// True inside the Android or iOS app, false in a browser.
export const isApp = Capacitor.isNativePlatform()

// The address to put in links that other people open. Inside the app the page's own address is local.
export const publicOrigin = () => (isApp ? String(import.meta.env.VITE_PUBLIC_URL || '').replace(/\/+$/, '') : window.location.origin)
