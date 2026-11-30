# Android and iOS apps (Capacitor)

The apps show the same screens as the website, packed inside the app. They talk to the live server.

## Before the apps can sign in
Deploy the current code to the live site. The older live server cannot sign in the apps.

## One-time setup on this Mac
- Android: install Android Studio and let it install the Android SDK.
- iPhone: install Xcode 26 or later from the Mac App Store.

## Build and open (in `frontend/`)
```bash
npm run build:app
```
```bash
npx cap open android
```
```bash
npx cap open ios
```
Run `build:app` again after every change to the screens.

The server address is in `frontend/.env.app`. The app id is `com.thehostelyard.app`; settle it before the first
store upload, because it cannot be changed afterwards (it appears in `capacitor.config.json`,
`android/app/build.gradle`, the Android Java package and the Xcode project).

## Done
- Android and iOS projects, camera permission, Android back button
- Sign-in with a token kept in the phone's secure storage
- ID photos shown inside the app; shared links point at the website

## Not done yet
- Tested on a real phone or simulator
- App icon and opening screen (needs a square logo, 1024 x 1024)
- PDF receipts and agreements, printing, CSV downloads
- Push notifications (needs Firebase and an Apple developer account)
- QR scanning at the gate, UPI app opening, offline message
- Account deletion request, privacy policy, store listings
