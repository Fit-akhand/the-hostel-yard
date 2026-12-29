const pad = (n) => String(n).padStart(2, '0')

export const toText = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const todayText = () => toText(new Date())
export const thisMonth = () => todayText().slice(0, 7)
export const daysInMonth = (month) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}
export const monthLabel = (month) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
}
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Calendar day in India, "YYYY-MM-DD", whatever the device's time zone is.
export const todayIndia = (at = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(at)
export const plusDays = (day, count) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + count)
  return d.toISOString().slice(0, 10)
}
// The months around a day, newest first: for "which month is this for?".
export const monthsAround = (day, back, ahead) => {
  const [y, m] = day.split('-').map(Number)
  return Array.from({ length: back + ahead + 1 }, (_, i) => new Date(Date.UTC(y, m - 1 + ahead - i, 1)).toISOString().slice(0, 7))
}
