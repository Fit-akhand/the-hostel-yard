import { CalendarDays, Coffee, ConciergeBell, Cookie, Soup } from 'lucide-react'
import { DAYS, MEALS } from '../../utils/menu'
import { cx } from '../../utils/format'

// The weekly menu drawn like the printed poster. It keeps its own paper colours in both themes.
// With `editable`, the same poster is filled in by typing straight into it.

const ICONS = { BREAKFAST: Coffee, LUNCH: ConciergeBell, SNACKS: Cookie, DINNER: Soup }

// "Sunday Feast: Chicken Curry + Rice" shows the heading, then the dishes joined by "+" on their own lines.
export const menuLines = (text) => {
  const value = String(text || '').trim()
  const match = /^([^:+]{2,24}):\s*(.+)$/s.exec(value)
  const parts = (match ? match[2] : value).split(/\s*\+\s*/).filter(Boolean)
  const size = parts.length > 3 ? 2 : 1
  const lines = []
  for (let i = 0; i < parts.length; i += size) lines.push(`${i ? '+ ' : ''}${parts.slice(i, i + size).join(' + ')}`)
  return { heading: match ? match[1] : null, lines }
}

function Dishes({ text }) {
  const { heading, lines } = menuLines(text)
  if (!lines.length) return <span className="text-lg" aria-label="Not served">—</span>
  return (
    <span className="block">
      {heading ? <span className="block text-base font-bold text-[#b4521f]">{heading}:</span> : null}
      {lines.map((line) => <span key={line} className="block">{line}</span>)}
    </span>
  )
}

function Cell({ day, meal, value, editable, onChange }) {
  if (!editable) {
    const tea = /\btea\b|coffee/i.test(value || '')
    return <><Dishes text={value} />{tea ? <Coffee size={20} className="ml-auto mt-1 text-[#a4663f]" aria-hidden="true" /> : null}</>
  }
  return (
    <textarea
      rows={3}
      value={value || ''}
      maxLength={200}
      aria-label={`${meal.label} on ${day.label}`}
      placeholder="—"
      onChange={(e) => onChange(day.id, meal.id, e.target.value)}
      className="w-full resize-y rounded-lg border border-dashed border-[#d8b79e] bg-white/70 p-2 text-center text-sm leading-snug text-[#1f1b18] placeholder:text-[#a08a7a] focus:border-solid focus:border-[#7a3e1d]"
    />
  )
}

function Time({ meal, timings, editable, onTime }) {
  if (editable) {
    return <input value={timings?.[meal.id] || ''} maxLength={40} aria-label={`${meal.label} time`} placeholder="Add time" onChange={(e) => onTime(meal.id, e.target.value)} className="mt-1 w-full rounded-md border border-white/40 bg-white/10 px-2 py-1 text-center text-xs font-medium max-md:min-h-10 text-white placeholder:text-white/70" />
  }
  return timings?.[meal.id] ? <span className="mt-0.5 block text-[11px] font-medium normal-case tracking-normal text-white/80">{timings[meal.id]}</span> : null
}

export function MenuPoster({ meals, grid, timings, note, today, propertyName, editable = false, onChange, onTime, onNote }) {
  const shown = MEALS.filter((m) => (meals?.length ? meals.includes(m.id) : true))
  // On a phone the days run one under the other, so today's food comes first and the rest of the week follows.
  const start = editable ? 0 : Math.max(0, DAYS.findIndex((d) => d.id === today))
  const phoneDays = [...DAYS.slice(start), ...DAYS.slice(0, start)]
  const value = (day, meal) => grid[`${day.id}:${meal.id}`] || ''

  return (
    <article className="print-area overflow-hidden rounded-2xl border border-[#e8d9cc] bg-[#fbf7f1] text-[#1f1b18] shadow-sm [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
      <header className="relative px-4 pb-4 pt-5 sm:px-6">
        <img src="/menu-thali.webp" alt="" className="absolute right-0 top-0 h-24 w-24 rounded-bl-full object-cover sm:h-36 sm:w-36" />
        <img src="/logo-full.webp" alt="The Hostel Yard" className="h-10 w-auto mix-blend-multiply sm:h-16" />
        <div className="mt-4 text-center sm:mt-2">
          <h2 className="text-2xl font-extrabold text-[#1f1b18] sm:text-4xl">Weekly Food Menu</h2>
          <div className="mx-auto mt-2 flex w-56 max-w-full items-center" aria-hidden="true"><span className="h-px flex-1 bg-[#7a3e1d]" /><span className="h-2.5 w-2.5 rounded-full bg-[#7a3e1d]" /><span className="h-px flex-1 bg-[#7a3e1d]" /></div>
          {propertyName ? <p className="mt-1.5 text-sm font-semibold text-[#7a3e1d]">{propertyName}</p> : null}
        </div>
      </header>

      {/* Wide screens and paper: the table. */}
      <div className="hidden px-4 pb-4 md:block sm:px-6 print:block">
        <div className="overflow-hidden rounded-xl border border-[#c99a7a]">
          <table className="w-full table-fixed border-collapse text-center text-sm">
            <thead>
              <tr className="bg-[#7a3e1d] text-white">
                <th className="w-40 border-r border-white/30 px-3 py-3 text-sm font-bold uppercase tracking-wide"><CalendarDays size={18} className="mr-2 inline" aria-hidden="true" />Days</th>
                {shown.map((meal) => {
                  const Icon = ICONS[meal.id]
                  return <th key={meal.id} className="border-r border-white/30 px-3 py-2 text-sm font-bold uppercase tracking-wide last:border-0"><Icon size={18} className="mr-2 inline" aria-hidden="true" />{meal.label}<Time meal={meal} timings={timings} editable={editable} onTime={onTime} /></th>
                })}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day) => (
                <tr key={day.id} className={cx('border-t border-[#c99a7a]', day.id === today && 'bg-[#fdead8]')}>
                  <th scope="row" className="border-r border-[#c99a7a] px-3 py-3 text-left text-base font-bold">
                    <CalendarDays size={20} className="mr-2 inline text-[#7a3e1d]" aria-hidden="true" />{day.label}
                    {day.id === today ? <span className="mt-1 block text-[11px] font-bold uppercase tracking-widest text-[#b4521f]">Today</span> : null}
                  </th>
                  {shown.map((meal) => <td key={meal.id} className="border-r border-[#c99a7a] px-3 py-3 align-middle last:border-0"><Cell day={day} meal={meal} value={value(day, meal)} editable={editable} onChange={onChange} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Phones: one block for each day. */}
      <div className="grid gap-3 px-3 pb-4 md:hidden print:hidden">
        {editable ? (
          <div className="grid gap-2 rounded-xl bg-[#7a3e1d] p-3">
            {shown.map((meal) => <label key={meal.id} className="grid grid-cols-[90px_1fr] items-center gap-2 text-xs font-bold uppercase text-white">{meal.label}<Time meal={meal} timings={timings} editable onTime={onTime} /></label>)}
          </div>
        ) : null}
        {phoneDays.map((day) => (
          <section key={day.id} className={cx('overflow-hidden rounded-xl border border-[#c99a7a]', day.id === today && 'ring-2 ring-[#b4521f]')}>
            <h3 className="flex items-center gap-2 bg-[#7a3e1d] px-3 py-2 text-sm font-bold text-white"><CalendarDays size={16} aria-hidden="true" />{day.label}{day.id === today ? <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[10px] uppercase text-[#7a3e1d]">Today</span> : null}</h3>
            <dl className={cx('divide-y divide-[#e3c9b6]', day.id === today && 'bg-[#fdead8]')}>
              {shown.map((meal) => {
                const Icon = ICONS[meal.id]
                return (
                  <div key={meal.id} className="grid grid-cols-[92px_1fr] gap-2 px-3 py-2.5">
                    <dt className="text-xs font-bold uppercase text-[#7a3e1d]"><Icon size={15} className="mr-1 inline" aria-hidden="true" />{meal.label}{!editable && timings?.[meal.id] ? <span className="mt-0.5 block font-medium normal-case text-[#6f5240]">{timings[meal.id]}</span> : null}</dt>
                    <dd className="min-w-0 text-sm">{editable ? <Cell day={day} meal={meal} value={value(day, meal)} editable onChange={onChange} /> : <Dishes text={value(day, meal)} />}</dd>
                  </div>
                )
              })}
            </dl>
          </section>
        ))}
      </div>

      {editable ? (
        <div className="px-4 pb-5 sm:px-6">
          <input value={note || ''} maxLength={300} aria-label="Note for residents" placeholder="Note for residents, e.g. Special dinner on Sunday" onChange={(e) => onNote(e.target.value)} className="w-full rounded-lg border border-dashed border-[#d8b79e] bg-white/70 px-3 py-2 text-center text-sm text-[#1f1b18] placeholder:text-[#a08a7a]" />
        </div>
      ) : note ? <p className="mx-4 mb-5 rounded-lg bg-[#fdead8] px-3 py-2 text-center text-sm font-semibold text-[#7a3e1d] sm:mx-6">{note}</p> : null}
    </article>
  )
}
