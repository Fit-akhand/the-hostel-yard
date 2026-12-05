import { useEffect, useRef, useState } from 'react'
import { Calendar } from 'lucide-react'
import { cx } from '../../utils/format'
import { dayFromText, textFromDay, typedDay } from '../../utils/dayText'

const problemWith = (text, min, max) => {
  if (!text) return ''
  const day = dayFromText(text)
  if (!day) return 'Enter the date as day/month/year.'
  if (min && day < min) return `Choose ${textFromDay(min)} or later.`
  if (max && day > max) return `Choose ${textFromDay(max)} or earlier.`
  return ''
}

// A date box that always reads day/month/year, whatever the language of the phone or computer.
// Same contract as <input type="date">: `value` is YYYY-MM-DD and onChange receives it in e.target.value.
export function DateInput({ value, onChange, min, max, disabled, className, inputClassName, name, type, ...props }) {
  const [text, setText] = useState(() => textFromDay(value))
  const [note, setNote] = useState('')
  const box = useRef(null)
  const picker = useRef(null)
  useEffect(() => { setText(textFromDay(value)) }, [value])
  // Stops a form being sent while the box shows something that was not accepted.
  useEffect(() => { box.current?.setCustomValidity(problemWith(text, min, max)) }, [text, min, max])

  const send = (day) => onChange?.({ target: { value: day, name } })

  const type_ = (event) => {
    const next = typedDay(event.target.value)
    setText(next)
    const complete = next.length === 10
    setNote(complete ? problemWith(next, min, max) : '')
    if (!next) send('')
    else if (complete && !problemWith(next, min, max)) send(dayFromText(next))
  }

  // Leaving the box: what it shows must be what will be saved.
  const leave = () => {
    const problem = problemWith(text, min, max)
    setNote(problem)
    if (problem) setText(textFromDay(value))
    else if (text) {
      const day = dayFromText(text)
      setText(textFromDay(day))
      if (day !== value) send(day)
    }
  }

  const choose = (event) => {
    setNote('')
    setText(textFromDay(event.target.value))
    send(event.target.value)
  }

  return (
    <div className={cx('w-full', className)}>
      <div className="relative">
        <input
          {...props}
          ref={box}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="dd/mm/yyyy"
          maxLength={10}
          value={text}
          disabled={disabled}
          onChange={type_}
          onBlur={leave}
          className={cx(inputClassName, 'pr-11')}
        />
        <Calendar size={17} aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
        {/* The device's own calendar, opened from the icon. `form` keeps it out of the form's checks. */}
        <input
          ref={picker}
          type="date"
          form="date-picker-only"
          tabIndex={-1}
          aria-hidden="true"
          title="Open calendar"
          value={value || ''}
          min={min}
          max={max}
          disabled={disabled}
          onChange={choose}
          onClick={() => { try { picker.current.showPicker() } catch { /* the device opens it by itself */ } }}
          className="absolute inset-y-0 right-0 w-11 cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
      </div>
      {note ? <p className="mt-1 text-xs text-danger" role="alert">{note}</p> : null}
    </div>
  )
}

// A date and a time. `value` is YYYY-MM-DDTHH:mm, as for <input type="datetime-local">.
export function DateTimeInput({ value, onChange, disabled, className, inputClassName, type, ...props }) {
  const [day = '', time = ''] = String(value || '').split('T')
  const send = (nextDay, nextTime) => onChange?.({ target: { value: nextDay ? `${nextDay}T${nextTime || '23:59'}` : '' } })
  return (
    <div className={cx('grid grid-cols-[1fr_auto] gap-2', className)}>
      <DateInput {...props} inputClassName={inputClassName} disabled={disabled} value={day} onChange={(e) => send(e.target.value, time)} />
      <input type="time" aria-label="Time" className={cx(inputClassName, '!w-32')} disabled={disabled || !day} value={time} onChange={(e) => send(day, e.target.value)} />
    </div>
  )
}
