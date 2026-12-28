// How bank lines and the entries of the app are put together. No database here, so it can be tested on its own.

const DAY_MS = 24 * 60 * 60 * 1000
export const daysApart = (a, b) => Math.abs(new Date(a) - new Date(b)) / DAY_MS
export const sameAmount = (a, b) => Math.abs(a - b) < 1
const sum = (entries) => entries.reduce((total, e) => total + e.amount, 0)

// Why a bank line is not in the app.
export const REASONS = {
  IN: ['CASH_DEPOSITED', 'OWN_ACCOUNTS', 'OWNER_MONEY', 'MONEY_BACK', 'INTEREST', 'NOT_HOSTEL', 'OTHER'],
  OUT: ['BANK_CHARGE', 'CASH_TAKEN', 'OWN_ACCOUNTS', 'OWNER_MONEY', 'NOT_HOSTEL', 'OTHER'],
}

// The transaction numbers in a text, in one form: capital letters, no leading zeros. A number needs six digits,
// so "000000" or a short note never matches anything.
export const refsIn = (text) => {
  const found = new Set()
  for (const token of String(text ?? '').toUpperCase().match(/[A-Z0-9]+/g) || []) {
    const digits = token.replace(/\D/g, '')
    if (digits.replace(/^0+/, '').length < 6) continue
    if (digits.length === token.length) found.add(token.replace(/^0+/, ''))
    else {
      found.add(token)
      for (const run of token.match(/\d{9,}/g) || []) if (run.replace(/^0+/, '').length >= 6) found.add(run.replace(/^0+/, ''))
    }
  }
  return [...found]
}

const share = (a, b) => a.some((ref) => b.includes(ref))
// Two short numbers can be the same by chance, so those must also be close in time.
const sameNumber = (line, entry) => line.refs.some((ref) => entry.refs.includes(ref) && (ref.length >= 10 || daysApart(line.day, entry.day) <= 10))

// Which lines of a new file are already saved. Lines of one day, direction and amount are compared by their
// transaction numbers; one without a number is taken as one that is already there.
export const sortNewLines = (incoming, saved) => {
  const groupOf = (l) => `${l.day}|${l.direction}|${l.amount}`
  const groups = new Map()
  for (const line of saved) groups.set(groupOf(line), [...(groups.get(groupOf(line)) || []), line])
  const known = []
  const fresh = []
  const waiting = []
  const taken = new Set()
  const take = (line, test) => {
    const old = (groups.get(groupOf(line)) || []).find((s) => !taken.has(s) && test(s))
    if (old) { taken.add(old); known.push(old) }
    return Boolean(old)
  }
  for (const line of incoming) if (!take(line, (s) => share(s.refs, line.refs))) waiting.push(line)
  const next = new Map()
  for (const line of waiting) {
    if (take(line, (s) => !s.refs.length || !line.refs.length)) continue
    const group = groupOf(line)
    const n = next.get(group) ?? Math.max(-1, ...(groups.get(group) || []).map((s) => s.n)) + 1
    next.set(group, n + 1)
    fresh.push({ ...line, n })
  }
  return { known, fresh }
}

// The state of every line:
//   MATCHED    in the app, by its transaction number or because a person chose the entries
//   DIFFERENT  the transaction number is in the app with another amount
//   EXPLAINED  a person wrote why it is not in the app
//   MISSING    not in the app; `maybe` are entries of that amount from about that day
// One entry never answers for two lines.
export const matchBank = ({ lines, entries }) => {
  const byKey = new Map(entries.map((e) => [e.key, e]))
  const used = new Set()
  const result = new Map()
  const set = (line, state, found, extra = {}) => {
    found.forEach((e) => used.add(e.key))
    result.set(String(line._id), { state, entries: found, maybe: [], ...extra })
  }
  const ordered = [...lines].sort((a, b) => a.day.localeCompare(b.day) || a.n - b.n)
  const left = () => ordered.filter((l) => !result.has(String(l._id)))

  for (const line of ordered) {
    if (!line.links?.length) continue
    const found = line.links.map((key) => byKey.get(key)).filter((e) => e && e.direction === line.direction && !used.has(e.key))
    if (found.length === line.links.length && sameAmount(sum(found), line.amount)) set(line, 'MATCHED', found, { chosen: true })
  }
  const numbered = (line) => entries.filter((e) => e.direction === line.direction && !used.has(e.key) && sameNumber(line, e))
  for (const line of left()) {
    const found = numbered(line)
    const one = found.filter((e) => sameAmount(e.amount, line.amount))
    if (found.length && sameAmount(sum(found), line.amount)) set(line, 'MATCHED', found)
    else if (one.length === 1) set(line, 'MATCHED', one)
  }
  for (const line of left()) {
    if (line.reason) { set(line, 'EXPLAINED', []); continue }
    const found = numbered(line)
    if (found.length) set(line, 'DIFFERENT', found)
  }
  for (const line of left()) {
    // What a person chose earlier was changed or removed since.
    set(line, 'MISSING', [], { changed: Boolean(line.links?.length) })
  }
  for (const line of ordered) {
    const r = result.get(String(line._id))
    if (r.state === 'MISSING') r.maybe = freeFor(line, entries, used).filter((e) => sameAmount(e.amount, line.amount) && daysApart(e.day, line.day) <= 5).slice(0, 3)
  }
  return { states: result, used }
}

// Entries a person may choose for this line, the likeliest first.
export const freeFor = (line, entries, used) =>
  entries
    .filter((e) => e.direction === line.direction && !used.has(e.key) && e.amount < line.amount + 1 && daysApart(e.day, line.day) <= 15)
    .sort((a, b) => sameAmount(b.amount, line.amount) - sameAmount(a.amount, line.amount) || daysApart(a.day, line.day) - daysApart(b.day, line.day))
