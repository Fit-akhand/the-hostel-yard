// The month's attendance as rows for a CSV: one column a day, then the totals.
const LETTER = { PRESENT: 'P', ABSENT: 'A', HALF_DAY: 'H', PAID_LEAVE: 'L', WEEKLY_OFF: 'W' }

export const registerColumns = (register) => {
  const days = Number(register.last.slice(8, 10))
  return [
    ['name', 'Name'], ['designation', 'Role'], ['propertyName', 'Property'],
    ...Array.from({ length: days }, (_, i) => [`d${i + 1}`, String(i + 1).padStart(2, '0')]),
    ['present', 'Present'], ['half', 'Half day'], ['absent', 'Absent'], ['leave', 'Paid leave'], ['off', 'Weekly off'], ['blank', 'Not marked'],
  ]
}

// A day before joining, after leaving or still to come is left empty. An unmarked weekly off is W, as salaries
// count it; any other day worked but not marked shows "—".
export const registerRows = (register) => {
  const days = Number(register.last.slice(8, 10))
  return register.rows.map((r) => {
    const row = { name: r.name, designation: r.designation, propertyName: r.propertyName || '', present: 0, half: 0, absent: 0, leave: 0, off: 0, blank: 0 }
    for (let d = 1; d <= days; d += 1) {
      const date = `${register.month}-${String(d).padStart(2, '0')}`
      const worked = date >= r.joinDate && (!r.leftDate || date <= r.leftDate) && date <= register.today
      const weeklyOff = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, d).getDay() === r.weeklyOff
      const status = r.marks[date] || (weeklyOff ? 'WEEKLY_OFF' : null)
      row[`d${d}`] = !worked ? '' : status ? LETTER[status] : '—'
      if (!worked) continue
      if (status === 'PRESENT') row.present += 1
      else if (status === 'HALF_DAY') row.half += 1
      else if (status === 'ABSENT') row.absent += 1
      else if (status === 'PAID_LEAVE') row.leave += 1
      else if (status === 'WEEKLY_OFF') row.off += 1
      else row.blank += 1
    }
    return row
  })
}
