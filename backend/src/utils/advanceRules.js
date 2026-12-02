export const advanceBalance = (advance) => (advance.status === 'ACTIVE' ? Math.max(0, advance.amount - advance.used - advance.refunded) : 0)

// Which advance pays how much of which rent. Oldest month first, oldest money first. An advance made for a month
// pays that month and later ones, never an older month. A month with a payment
// already reported and waiting to be checked is skipped, so the same rent is never paid twice.
export const planAdvanceUse = ({ advances, dues, waiting = new Set() }) => {
  const money = advances.map((a) => ({ advance: a, left: advanceBalance(a) })).filter((m) => m.left > 0)
  const open = dues
    .filter((d) => !['PAID', 'CANCELLED'].includes(d.status) && !waiting.has(String(d._id)))
    .sort((a, b) => a.billingMonth.localeCompare(b.billingMonth) || new Date(a.dueDate) - new Date(b.dueDate))
  const uses = []
  for (const due of open) {
    let owed = due.amount - due.paidAmount
    for (const source of money) {
      if (owed <= 0) break
      if (source.advance.forMonth && due.billingMonth < source.advance.forMonth) continue
      const amount = Math.min(owed, source.left)
      if (amount <= 0) continue
      uses.push({ advance: source.advance, due, amount })
      source.left -= amount
      owed -= amount
    }
  }
  return uses
}
