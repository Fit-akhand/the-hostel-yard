// Sets the saved light or dark theme before the page is drawn, so there is no flash. It is a separate file so the
// page needs no inline script, which lets the Content-Security-Policy refuse every inline script.
try {
  var t = localStorage.getItem('thy-theme') || 'light'
  document.documentElement.setAttribute('data-theme', t)
} catch (e) {}
