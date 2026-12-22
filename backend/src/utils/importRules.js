// Turns the cells of an Excel or CSV row into the details of one resident. Every value may be text or a number.

const text = (value) => String(value ?? '').trim()
const pad = (n) => String(n).padStart(2, '0')
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

const realDay = (y, m, d) => {
  const date = new Date(Date.UTC(y, m - 1, d))
  return y >= 2000 && y < 2100 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null
}
const fullYear = (y) => (y.length === 2 ? 2000 + Number(y) : Number(y))
const monthNo = (word) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1

// Days as Excel keeps them (a count from 1900), dd/mm/yyyy, yyyy-mm-dd or 5 Jan 2026. Never mm/dd.
export const readDay = (value) => {
  const raw = text(value)
  if (/^\d{5}(\.\d+)?$/.test(raw)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(raw)) * 86400000)
    return realDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
  }
  let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/)
  if (m) return realDay(Number(m[1]), Number(m[2]), Number(m[3]))
  m = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/)
  if (m) return realDay(fullYear(m[3]), Number(m[2]), Number(m[1]))
  m = raw.match(/^(\d{1,2})[ -]([a-z]{3,9})[ ,-]+(\d{4}|\d{2})$/i)
  return m && monthNo(m[2]) ? realDay(fullYear(m[3]), monthNo(m[2]), Number(m[1])) : null
}

// A month: 12/2026, 2026-12, Dec 2026, or any day in it.
export const readMonth = (value) => {
  const raw = text(value)
  let m = raw.match(/^(\d{1,2})[/-](\d{4})$/)
  if (m) return realDay(Number(m[2]), Number(m[1]), 1)?.slice(0, 7) || null
  m = raw.match(/^(\d{4})-(\d{1,2})$/)
  if (m) return realDay(Number(m[1]), Number(m[2]), 1)?.slice(0, 7) || null
  m = raw.match(/^([a-z]{3,9})[ -]+(\d{4}|\d{2})$/i)
  if (m) return monthNo(m[1]) ? `${fullYear(m[2])}-${pad(monthNo(m[1]))}` : null
  return readDay(raw)?.slice(0, 7) || null
}

export const readMoney = (value) => {
  const raw = text(value).replace(/^(₹|rs\.?|inr)\s*/i, '').replace(/[,\s]/g, '').replace(/\/-$/, '')
  return /^\d+(\.\d{1,2})?$/.test(raw) ? Math.round(Number(raw)) : null
}

const readWord = (value, words) => {
  const raw = text(value).toLowerCase().replace(/[^a-z0-9]/g, '')
  return Object.keys(words).find((key) => words[key].includes(raw)) || null
}
const GENDERS = { MALE: ['m', 'male', 'boy'], FEMALE: ['f', 'female', 'girl'], OTHER: ['o', 'other'] }
const METHODS = { CASH: ['cash'], UPI: ['upi', 'gpay', 'googlepay', 'phonepe', 'paytm'], BANK_TRANSFER: ['bank', 'banktransfer', 'neft', 'imps', 'rtgs', 'transfer'], OTHER: ['other', 'cheque', 'card'] }
const CYCLES = { '1-7': ['1', '17', '1to7', '1st'], '15-20': ['15', '1520', '15to20', '15th'] }

export const placeKey = (value, word) => text(value).toLowerCase().replace(new RegExp(`^${word}\\s*(no\\.?\\s*)?`), '').replace(/\s+/g, '')

// Gives { data, problems }. `data` is what addExistingResident takes, without the bed.
export const readRow = (row) => {
  const problems = []
  const need = (label, value, read, hint) => {
    if (!text(value)) { problems.push(`${label} is empty.`); return null }
    const got = read(value)
    if (got === null) problems.push(`${label} “${text(value).slice(0, 40)}” is not clear. ${hint}`)
    return got
  }
  const maybe = (label, value, read, hint) => (text(value) ? need(label, value, read, hint) : undefined)
  const DAY = 'Write it as 25/12/2026.'
  const MONEY = 'Write only the amount, like 8500.'

  if (text(row.name).length < 2) problems.push('Name is empty.')
  const phone = text(row.phone).replace(/[\s()-]/g, '').replace(/\.0$/, '').replace(/^(\+?91|0)(?=\d{10}$)/, '')
  if (!phone) problems.push('Mobile number is empty.')
  else if (!/^[6-9]\d{9}$/.test(phone)) problems.push(`Mobile number “${text(row.phone).slice(0, 20)}” must have 10 digits and start with 6, 7, 8 or 9.`)

  const moveInDate = need('Shifted on', row.moveInDate, readDay, DAY)
  const data = {
    name: text(row.name), phone,
    gender: maybe('Gender', row.gender, (v) => readWord(v, GENDERS), 'Write Male, Female or Other.'),
    moveInDate,
    monthlyRent: need('Rent', row.monthlyRent, readMoney, MONEY),
    cycle: maybe('Rent cycle', row.cycle, (v) => readWord(v, CYCLES), 'Write 1-7 or 15-20.'),
    billsFrom: maybe('Rent due from', row.billsFrom, readMonth, 'Write the month as 12/2026.'),
    security: null,
  }
  const amount = maybe('Security received', row.security, readMoney, MONEY)
  const agreed = maybe('Full security', row.securityAgreed, readMoney, MONEY)
  if (amount) {
    data.security = {
      amount, ...(agreed ? { agreed } : {}),
      // Most registers have one date for both.
      receivedOn: text(row.securityOn) ? need('Security date', row.securityOn, readDay, DAY) : moveInDate,
      method: text(row.securityMethod) ? need('Security paid by', row.securityMethod, (v) => readWord(v, METHODS), 'Write Cash, UPI or Bank.') : 'OTHER',
    }
  } else if (agreed) problems.push('Full security is filled in, but Security received is empty.')
  return { data: Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)), problems }
}
