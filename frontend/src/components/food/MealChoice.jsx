import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { residentApi } from '../../services/apis'
import { Button, Card } from '../ui'
import { MEALS } from '../../utils/menu'
import { asArray } from '../../utils/collections'
import { plusDays, todayIndia } from '../../utils/dates'
import { cx } from '../../utils/format'
import { toast } from '../../store/toastStore'

const label = Object.fromEntries(MEALS.map((m) => [m.id, m.label]))
const dayName = (day) => {
  const date = new Date(`${day}T00:00:00`)
  return `${day !== plusDays(todayIndia(), 1) ? date.toLocaleDateString('en-GB', { weekday: 'long' }) : 'Tomorrow'}, ${date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' })}`
}

// The resident says which meals they will not eat in the coming week.
export function MealChoice() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['my-meals'], queryFn: residentApi.meals })
  const save = useMutation({
    mutationFn: residentApi.saveMeals,
    onSuccess: (data) => qc.setQueryData(['my-meals'], data),
    onError: (e) => { toast.error(e.message); qc.invalidateQueries({ queryKey: ['my-meals'] }) },
  })
  const days = asArray(query.data?.days)
  if (query.isError) return <p className="mb-5 text-sm text-danger">{query.error.message}</p>
  if (!days.length) return null
  return (
    <Card className="mb-5 p-4 sm:p-5">
      <h2 className="font-display text-lg text-ink-950">Not eating with us?</h2>
      <p className="text-sm text-ink-600">Tap a meal you will skip, so food is not wasted. You can change a day until midnight before it.</p>
      <ul className="mt-3 divide-y divide-line">
        {days.map(({ day, meals }) => {
          const skipped = meals.filter((m) => m.skipped).map((m) => m.meal)
          const all = skipped.length === meals.length
          const set = (skip) => save.mutate({ day, skip })
          return (
            <li key={day} className="flex flex-wrap items-center gap-2 py-3">
              <span className="flex w-full items-center justify-between gap-2 text-sm font-semibold text-ink-950 sm:w-40">
                {dayName(day)}
                {meals.length > 1 ? <Button size="sm" variant="ghost" className="-my-1 sm:hidden" disabled={save.isPending} onClick={() => set(all ? [] : meals.map((m) => m.meal))}>{all ? 'Eating all day' : 'Skip all day'}</Button> : null}
              </span>
              {meals.map((m) => (
                <button
                  key={m.meal} type="button" aria-pressed={m.skipped} disabled={save.isPending} aria-label={`${label[m.meal]}: ${m.skipped ? 'not eating' : 'eating'}`}
                  onClick={() => set(m.skipped ? skipped.filter((x) => x !== m.meal) : [...skipped, m.meal])}
                  className={cx('min-h-10 flex-1 rounded-full border px-2 text-[13px] font-medium transition-colors sm:flex-none sm:px-3.5 sm:text-sm', m.skipped ? 'border-line bg-ink-50 text-ink-500 line-through' : 'border-success/40 text-success')}
                >
                  {label[m.meal]}
                </button>
              ))}
              {meals.length > 1 ? <Button size="sm" variant="ghost" className="max-sm:hidden" disabled={save.isPending} onClick={() => set(all ? [] : meals.map((m) => m.meal))}>{all ? 'Eating all day' : 'Skip all day'}</Button> : null}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
