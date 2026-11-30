// The Android and iOS apps. Their pages run on a local address of their own, where browsers (iPhone above
// all) do not keep our cookie, so they sign in with a token kept in the phone's secure storage instead.
export const APP_ORIGINS = ['capacitor://localhost', 'https://localhost']

// Asking for the token is only honoured from the app itself: a web page keeps its cookie, which scripts
// cannot read.
export const isAppSignIn = (req) => {
  const origin = req.get('origin')
  return req.get('x-client') === 'app' && (!origin || APP_ORIGINS.includes(origin))
}

// A cookie is never accepted from an app address, so allowing those addresses opens nothing to other sites.
export const ignoreAppCookies = (req, _res, next) => {
  if (APP_ORIGINS.includes(req.get('origin'))) req.cookies = {}
  next()
}

export const tokenFrom = (req) => {
  const [scheme, token] = String(req.get('authorization') || '').split(' ')
  return scheme === 'Bearer' && token ? token : req.cookies?.accessToken
}
