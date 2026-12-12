// Sets the saved light or dark theme before the page is drawn, so there is no flash. It is a separate file so the
// page needs no inline script, which lets the Content-Security-Policy refuse every inline script.
try {
  var t = localStorage.getItem('thy-theme') || 'light'
  document.documentElement.setAttribute('data-theme', t)
} catch (e) {}

// The fonts are added here so they never hold up the first paint. The text shows in the normal font and switches when they arrive.
var fonts = document.createElement('link')
fonts.rel = 'stylesheet'
fonts.href = 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Outfit:wght@300;400;500;600;700&display=swap'
document.head.appendChild(fonts)
