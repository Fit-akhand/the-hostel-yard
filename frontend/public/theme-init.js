// Sets the saved light or dark theme before the page is drawn, so there is no flash. It is a separate file so the
// page needs no inline script, which lets the Content-Security-Policy refuse every inline script.
try {
  var t = localStorage.getItem('thy-theme') || 'light'
  document.documentElement.setAttribute('data-theme', t)
} catch (e) {}

// While a new release is going out, one of its files can be missing for a few seconds. The browser keeps that "not
// found" answer for a year and the page stays without its design. So when a file fails, ask the server for it again
// and open the page once more.
window.thyFreshFiles = function () {
  try {
    if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem('thy-reloaded') || 0) < 10000) return
    sessionStorage.setItem('thy-reloaded', String(Date.now()))
  } catch (e) { return }
  var ours = location.origin + '/assets/'
  var urls = performance.getEntriesByType('resource').map(function (r) { return r.name })
  document.querySelectorAll('script[src],link[href]').forEach(function (el) { urls.push(el.src || el.href) })
  urls = urls.filter(function (url, i) { return url.indexOf(ours) === 0 && urls.indexOf(url) === i })
  Promise.all(urls.map(function (url) {
    return fetch(url, { cache: 'force-cache' })
      .then(function (r) { return r.ok ? null : fetch(url, { cache: 'reload' }) })
      .catch(function () {})
  })).then(function () { location.reload() })
}
window.addEventListener('error', function (event) {
  var el = event.target
  if (el && (el.tagName === 'LINK' || el.tagName === 'SCRIPT') && String(el.href || el.src).indexOf(location.origin + '/assets/') === 0) window.thyFreshFiles()
}, true)
