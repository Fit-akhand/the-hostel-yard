// Expenses put together by a label, biggest total first. The same name typed with different capitals or spaces is one name.
const tidy = (label) => String(label || '').trim().replace(/\s+/g, ' ')

export const groupExpenses = (rows, labelOf) => {
  const groups = new Map()
  for (const row of rows) {
    const label = tidy(labelOf(row))
    const group = groups.get(label.toLowerCase()) || { label, total: 0, rows: [] }
    group.total += row.amount
    group.rows.push(row)
    groups.set(label.toLowerCase(), group)
  }
  return [...groups.values()].sort((a, b) => b.total - a.total)
}

// Who was paid. "Other" is told apart by what it was for. Payments with no name come last.
export const nameGroups = (rows) => {
  const groups = groupExpenses(rows, (r) => (r.category === 'OTHER' && r.type) || r.paidTo)
  return [...groups.filter((g) => g.label), ...groups.filter((g) => !g.label)].map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => a.day.localeCompare(b.day)) }))
}
