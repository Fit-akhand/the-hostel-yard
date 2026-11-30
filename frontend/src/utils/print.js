import { isApp } from '../native/platform'
import { toast } from '../store/toastStore'

// Prints only the element with the class "print-area" (used for pop-ups such as the gate QR poster).
// Phone apps have no print window; say so instead of doing nothing.
export function printPage() {
  if (isApp) toast.error('Printing is not in the app yet. Open this on the website to print or save it.')
  else window.print()
}

export function printArea() {
  if (isApp) return printPage()
  document.body.classList.add('printing-area')
  const done = () => {
    document.body.classList.remove('printing-area')
    window.removeEventListener('afterprint', done)
  }
  window.addEventListener('afterprint', done)
  window.print()
}
