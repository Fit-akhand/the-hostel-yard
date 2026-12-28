// Reads a bank statement that was downloaded as CSV (HDFC, SBI, ICICI and most banks offer it).
// Everything here runs in the browser: the file is never uploaded anywhere.
import { readXlsx } from './xlsx.js'

// Splits CSV text into rows of cells. Handles quoted cells that contain commas, quotes or line breaks.
export const parseCsv = (text) => {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  const source = String(text).replace(/^﻿/, '')

  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''))
}

export const toNumber = (value) => {
  const n = Number(String(value ?? '').replace(/[,₹\s]/g, ''))
  return Number.isFinite(n) ? n : 0
}

const find = (header, pattern) => header.findIndex((h) => pattern.test(h))

// Finds the header row and the columns we need, then returns only the money that came IN.
export const extractCredits = (rows) => {
  const headerIndex = rows.findIndex((r) => {
    const h = r.map((c) => String(c).trim().toLowerCase())
    return h.some((c) => /narration|description|particulars|remarks/.test(c)) && h.some((c) => /deposit|credit|amount/.test(c))
  })
  if (headerIndex < 0) throw new Error('Could not find the column headings. Download the statement as CSV and upload it without editing.')

  const header = rows[headerIndex].map((c) => String(c).trim().toLowerCase())
  const col = {
    date: find(header, /^(txn |transaction |value )?date|^date/),
    narration: find(header, /narration|description|particulars|remarks/),
    ref: find(header, /ref|chq|cheque/),
    credit: find(header, /deposit|credit|cr amount|amount in/),
    amount: find(header, /^amount/),
    type: find(header, /dr\s*\/\s*cr|cr\s*\/\s*dr|^type/),
  }
  if (col.credit < 0 && col.amount < 0) throw new Error('Could not find the deposit / credit column in this statement.')

  const credits = []
  for (const r of rows.slice(headerIndex + 1)) {
    let amount = col.credit >= 0 ? toNumber(r[col.credit]) : 0
    // One "Amount" column with a Dr/Cr marker instead of separate columns.
    if (!amount && col.credit < 0 && col.amount >= 0 && /^cr/i.test(String(r[col.type] || '').trim())) amount = toNumber(r[col.amount])
    if (amount > 0) {
      credits.push({
        date: col.date >= 0 ? String(r[col.date]).trim() : '',
        narration: String(r[col.narration] ?? '').trim(),
        ref: col.ref >= 0 ? String(r[col.ref] ?? '').trim() : '',
        amount,
      })
    }
  }
  return credits
}

// ── Both directions, for the accountant ──

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const two = (n) => String(n).padStart(2, '0')

// "05/01/27", "05-Jan-2027", "2027-01-05 10:22" or Excel's count of days, as YYYY-MM-DD. Indian banks write the
// day first. Null when it is not a date.
export const dayFrom = (value) => {
  const make = (y, m, d) => {
    const date = new Date(Date.UTC(y, m - 1, d))
    return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? `${y}-${two(m)}-${two(d)}` : null
  }
  if (typeof value === 'number') return value > 36526 && value < 73051 ? new Date((Math.floor(value) - 25569) * 86400000).toISOString().slice(0, 10) : null
  const text = String(value ?? '').trim()
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/)
  if (m) return make(+m[1], +m[2], +m[3])
  m = text.match(/^(\d{1,2})[-/. ]([a-z]{3,9}|\d{1,2})[-/., ]+(\d{4}|\d{2})(?!\d)/i)
  if (!m) return null
  const month = /\d/.test(m[2]) ? +m[2] : MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1
  return month ? make(m[3].length === 2 ? 2000 + +m[3] : +m[3], month, +m[1]) : null
}

// The transaction numbers of a line: the reference column, and in the words the 12-digit UPI and IMPS numbers and
// the NEFT and RTGS ones. Mobile numbers and branch codes are left out.
export const refsOf = (narration, ref) => {
  const tokens = (text) => String(text ?? '').toUpperCase().match(/[A-Z0-9]+/g) || []
  const useful = (t) => t.replace(/\D/g, '').replace(/^0+/, '').length >= 6 && t.length <= 40 && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(t) && !/^(91)?[6-9]\d{9}$/.test(t)
  const inWords = tokens(narration).filter((t) => /^\d{12}$/.test(t) || /^[A-Z]{4}[A-Z0-9]*\d{8,}$/.test(t))
  return [...new Set([...tokens(ref), ...inWords].filter(useful))].slice(0, 8)
}

// What the bank wrote on a line often has names in it, so it is never sent. It is remembered only while the app
// stays open, to help recognise a line that has no number.
let remembered = []
export const rememberWords = (lines) => { remembered = [...lines.filter((l) => l.words), ...remembered].slice(0, 3000) }
export const wordsOn = (line) => {
  const alike = remembered.filter((l) => l.day === line.day && l.direction === line.direction && l.amount === line.amount)
  const plain = (ref) => ref.replace(/^0+/, '')
  const exact = alike.filter((l) => l.refs.some((ref) => line.refs.includes(plain(ref))))
  return [...new Set((exact.length ? exact : alike.filter((l) => !l.refs.length === !line.refs.length)).map((l) => l.words))].join(' / ')
}

// Every line of the statement, money in and out.
export const statementLines = (rows) => {
  const clean = rows.map((r) => r.map((c) => String(c).trim().toLowerCase().replace(/\s+/g, ' ')))
  const at = clean.findIndex((h) => h.some((c) => /narration|description|particulars|remarks|details/.test(c)) && h.some((c) => /deposit|credit|amount/.test(c)) && h.some((c) => /date/.test(c)))
  if (at < 0) throw new Error('Could not find the column headings. Download the statement as Excel or CSV and choose it without editing.')
  const h = clean[at]
  const MARK = /dr\.?\s*\/\s*cr|cr\.?\s*\/\s*dr|debit\s*\/\s*credit|credit\s*\/\s*debit|^type|^transaction type/
  const type = find(h, MARK)
  const column = (pattern) => h.findIndex((c) => !MARK.test(c) && !/balance/.test(c) && pattern.test(c))
  const col = {
    date: column(/^(txn|transaction|tran|trans)\.? date/) >= 0 ? column(/^(txn|transaction|tran|trans)\.? date/) : column(/date/),
    words: column(/narration|description|particulars|remarks|details/),
    ref: column(/ref|chq|cheque|utr/),
    in: column(/deposit|credit|\bcr\b|amount in/),
    out: column(/withdrawal|debit|\bdr\b|amount out/),
    amount: column(/amount/),
  }
  const apart = col.in >= 0 && col.out >= 0
  if (!apart && col.amount < 0) throw new Error('Could not find the money in and money out columns in this statement.')

  const lines = []
  let unread = 0
  for (const r of rows.slice(at + 1)) {
    let direction
    let amount
    if (apart) {
      const [into, out] = [toNumber(r[col.in]), toNumber(r[col.out])]
      direction = into > 0 ? 'IN' : 'OUT'
      amount = into > 0 ? into : out
    } else {
      const value = toNumber(String(r[col.amount] ?? '').replace(/\(?\s*(cr|dr)\.?\s*\)?/i, ''))
      const mark = String((type >= 0 ? r[type] : r[col.amount]) ?? '')
      direction = /cr/i.test(mark) ? 'IN' : /dr|debit/i.test(mark) || value < 0 ? 'OUT' : type >= 0 ? null : 'IN'
      amount = Math.abs(value)
    }
    if (!(amount > 0)) continue
    const day = dayFrom(r[col.date])
    // Totals at the end have an amount and no date. A line with words and a date that cannot be read is a problem.
    if (!day || !direction) { if (/\d/.test(String(r[col.date] ?? '')) && String(r[col.words] ?? '').trim()) unread += 1; continue }
    lines.push({ day, direction, amount: Math.round(amount * 100) / 100, refs: refsOf(r[col.words], col.ref >= 0 ? r[col.ref] : ''), words: String(r[col.words] ?? '').trim().replace(/\s+/g, ' ').slice(0, 200) })
  }
  if (unread) throw new Error(`${unread} line${unread > 1 ? 's' : ''} in this file could not be read. Download the statement again as Excel or CSV.`)
  if (!lines.length) throw new Error('No money in or out was found in this file.')
  return lines
}

const htmlRows = (text) => [...text.matchAll(/<tr[\s>][\s\S]*?<\/tr>/gi)].map(([row]) =>
  [...row.matchAll(/<t[dh](?:\s[^>]*)?>([\s\S]*?)<\/t[dh]>/gi)].map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim()))

// The rows of a statement file. Some banks name a text or web page file ".xls", so the content decides.
export const statementRows = async (file) => {
  if (file.size > 5 * 1024 * 1024) throw new Error('This file is larger than 5 MB. Choose a shorter period.')
  const buffer = await file.arrayBuffer()
  const head = [...new Uint8Array(buffer.slice(0, 4))].map((b) => b.toString(16).padStart(2, '0')).join('')
  if (head === '504b0304') return readXlsx(buffer)
  if (head === 'd0cf11e0') throw new Error('This is an old Excel file or it has a password. Open it, save it as .xlsx without a password, and choose it again.')
  if (head === '25504446') throw new Error('This is a PDF. Download the statement as Excel or CSV.')
  const text = new TextDecoder().decode(buffer)
  if (/<tr[\s>]/i.test(text)) return htmlRows(text)
  const first = text.split(/\r?\n/).slice(0, 40).join('\n')
  return (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? text.split(/\r?\n/).map((l) => l.split('\t').map((c) => c.replace(/^"|"$/g, ''))) : parseCsv(text)
}
