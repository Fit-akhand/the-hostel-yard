import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MessageCircle } from 'lucide-react'
import { foodMenuApi } from '../../services/apis'
import { Button, Card, Input } from '../ui'
import { MEALS } from '../../utils/menu'
import { asArray } from '../../utils/collections'
import { formatDate } from '../../utils/format'
import { plusDays, todayIndia } from '../../utils/dates'

const label = Object.fromEntries(MEALS.map((m) => [m.id, m.label]))

// How many to cook for, meal by meal. Shown only once the property has a saved menu.
export function MealCount({ propertyId, propertyName }) {
  const today = todayIndia()
  const [day, setDay] = useState(plusDays(today, 1))
  const query = useQuery({ queryKey: ['meal-count', propertyId, day], queryFn: () => foodMenuApi.count(propertyId, day), enabled: Boolean(propertyId && day) })
  const data = query.data
  const meals = asArray(data?.meals)
  if (query.isError) return <p className="mt-5 text-sm text-danger">{query.error.message}</p>
  if (data && !data.hasMenu) return null
  // Numbers only: the message goes to the kitchen without anybody's name.
  const text = data ? [`${propertyName || 'Food'}, ${formatDate(day)}`, ...meals.map((m) => `${label[m.meal]}: ${m.eating} (${m.items})`)].join('\n') : ''
  const quick = (value, name) => <Button size="sm" variant={day === value ? 'primary' : 'secondary'} aria-pressed={day === value} onClick={() => setDay(value)}>{name}</Button>
  return (
    <Card className="mt-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg text-ink-950">How many to cook for</h2>
        <div className="flex flex-wrap items-center gap-2">
          {quick(today, 'Today')}{quick(plusDays(today, 1), 'Tomorrow')}
          <div className="w-40"><Input type="date" aria-label="Day" value={day} max={plusDays(today, 7)} onChange={(e) => e.target.value && setDay(e.target.value)} /></div>
        </div>
      </div>
      {!meals.length ? <p className="mt-4 text-sm text-ink-600">{data ? 'The menu has no dishes for this day.' : 'Loading…'}</p> : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {meals.map((m) => (
              <div key={m.meal} className="min-w-0">
                <p className="text-sm text-ink-600">{label[m.meal]}</p>
                <p className="font-display text-3xl text-ink-950">{m.eating}</p>
                <p className="break-words text-xs text-ink-500">{m.items}</p>
                {m.notEating.length ? (
                  <details className="mt-1 text-xs text-ink-600">
                    <summary className="cursor-pointer py-1">{m.notEating.length} not eating</summary>
                    <ul>{m.notEating.map((n, i) => <li key={i}>{n.name}{n.room ? ` · Room ${n.room}` : ''}</li>)}</ul>
                  </details>
                ) : null}
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="text-sm text-ink-600">{data.residents} resident{data.residents === 1 ? '' : 's'} on this day. Staff and guests are not counted.</p>
            <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><Button size="sm" variant="secondary"><MessageCircle size={16} /> Send to kitchen</Button></a>
          </div>
        </>
      )}
    </Card>
  )
}
