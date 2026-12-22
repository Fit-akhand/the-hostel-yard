import { parseCsv } from './bankStatement'
import { readXlsx } from './xlsx'

// The columns of the Excel sheet of residents: [field, heading, other headings that mean the same].
export const COLUMNS = [
  ['room', 'Room', /^room(no|number)?$/],
  ['bed', 'Bed', /^bed(no|number)?$/],
  ['name', 'Name', /^(resident|tenant|guest|full)?name$/],
  ['phone', 'Mobile number', /^(mobile|phone|contact)(no|number)?$/],
  ['gender', 'Gender', /^(gender|sex)$/],
  ['moveInDate', 'Shifted on', /^(shiftedon|shiftingdate|joiningdate|joinedon|dateofjoining|movein(date)?)$/],
  ['monthlyRent', 'Rent', /^(monthly)?rent(amount)?$/],
  ['cycle', 'Rent cycle', /^(rent)?cycle$/],
  ['billsFrom', 'Rent due from', /^rentduefrom(month)?$/],
  ['security', 'Security received', /^(security|deposit|securitydeposit|securityreceived)$/],
  ['securityAgreed', 'Full security', /^(fullsecurity|securityagreed|totalsecurity)$/],
  ['securityOn', 'Security date', /^security(received)?(date|on)$/],
  ['securityMethod', 'Security paid by', /^security(paidby|method|mode)$/],
]
const NEEDED = ['room', 'bed', 'name', 'phone', 'moveInDate', 'monthlyRent']
const headingOf = (field) => COLUMNS.find(([f]) => f === field)[1]
const plain = (text) => String(text ?? '').toLowerCase().replace(/[^a-z]/g, '')

// Finds the headings and turns the rows below into residents. Rows with only a room and bed are vacant beds.
export const residentsFromRows = (rows) => {
  const matches = (row) => COLUMNS.map(([, heading, other]) => row.findIndex((cell) => plain(cell) === plain(heading) || other.test(plain(cell))))
  const at = rows.slice(0, 20).findIndex((row) => matches(row).filter((i) => i >= 0).length >= 4)
  if (at < 0) throw new Error('The headings were not found. Download the sheet from here and fill it in.')
  const places = matches(rows[at])
  const missing = NEEDED.filter((field) => places[COLUMNS.findIndex(([f]) => f === field)] < 0)
  if (missing.length) throw new Error(`These columns are missing: ${missing.map(headingOf).join(', ')}.`)

  return rows.slice(at + 1).map((row, i) => {
    const cells = COLUMNS.flatMap(([field], c) => {
      const value = places[c] < 0 ? '' : row[places[c]] ?? ''
      const text = typeof value === 'string' ? value.trim().slice(0, 200) : value
      return text === '' ? [] : [[field, text]]
    })
    return { line: at + i + 2, ...Object.fromEntries(cells) }
  }).filter((row) => Object.keys(row).some((key) => !['line', 'room', 'bed', 'gender'].includes(key)))
}

export const readResidentSheet = async (file) => {
  if (file.size > 5 * 1024 * 1024) throw new Error('This file is larger than 5 MB. Keep only the residents in it.')
  if (/\.xls$/i.test(file.name)) throw new Error('This is an old Excel file. Save it as .xlsx and choose it again.')
  const rows = /\.csv$/i.test(file.name) ? parseCsv(await file.text()) : await readXlsx(await file.arrayBuffer())
  const residents = residentsFromRows(rows)
  if (!residents.length) throw new Error('No resident is filled in on the first sheet.')
  if (residents.length > 300) throw new Error('Add up to 300 residents at a time.')
  return residents
}

export const residentTemplate = (vacant) => [
  { name: 'Residents', rows: [COLUMNS.map(([, heading]) => heading), ...vacant.map(({ room, bed }) => [String(room), String(bed)])] },
  { name: 'How to fill', rows: [
    ['Column', 'What to write', 'Example'],
    ['Room, Bed', 'Already filled in with your vacant beds. Leave the rest of a row empty if nobody lives there.', '101, A'],
    ['Name', 'Needed', 'Amit Kumar'],
    ['Mobile number', 'Needed. 10 digits.', '9876543210'],
    ['Gender', 'Male, Female or Other', 'Male'],
    ['Shifted on', 'Needed. Day/month/year.', '05/11/2026'],
    ['Rent', 'Needed. Rent for one month.', '8500'],
    ['Rent cycle', '1-7 or 15-20. Empty: it follows the shifting date.', '1-7'],
    ['Rent due from', 'The first month still to be paid. A bill is made for each month from then. Empty: this month.', '12/2026'],
    ['Security received', 'What you have received so far. Empty: none.', '5000'],
    ['Full security', 'Only if part of the security is still to come.', '8500'],
    ['Security date', 'Empty: the shifting date.', '05/11/2026'],
    ['Security paid by', 'Cash, UPI or Bank', 'UPI'],
  ] },
]
