// Dates are shown and typed as day/month/year, and stored as YYYY-MM-DD.

export const textFromDay = (day) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(day || ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

// '' unless the text is a real calendar date with a four-digit year.
export const dayFromText = (text) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(text || '').trim())
  if (!m) return ''
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (year < 1900 || year > 2100) return ''
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : ''
}

// Tidies what is being typed: adds the slashes, and the zero in "1/" or "1/9/". Also accepts . - and spaces.
export const typedDay = (raw) => {
  const text = String(raw || '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return textFromDay(text)
  let out = ''
  let part = 0
  let length = 0
  for (const ch of String(raw || '').replace(/[.\- ]/g, '/').replace(/[^\d/]/g, '')) {
    if (ch === '/') {
      if (!length || part === 2) continue
      if (length === 1) out = `${out.slice(0, -1)}0${out.slice(-1)}`
      out += '/'
      part += 1
      length = 0
      continue
    }
    if (length === (part < 2 ? 2 : 4)) {
      if (part === 2) continue
      out += '/'
      part += 1
      length = 0
    }
    out += ch
    length += 1
  }
  return out
}
