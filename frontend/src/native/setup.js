import { App as NativeApp } from '@capacitor/app'
import { isApp } from './platform'

// Android's back button goes back a page, and leaves the app from the first one.
export const setUpApp = () => {
  if (!isApp) return
  NativeApp.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) window.history.back()
    else NativeApp.exitApp()
  })
}
