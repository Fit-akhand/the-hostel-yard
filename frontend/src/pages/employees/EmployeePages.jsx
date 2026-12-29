import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { attendanceApi, employeeApi, payrollApi, propertyApi } from '../../services/apis'
import { Badge, Button, Card, Field, Input, PageHeader, SaveBar, Select } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { ID_TYPES } from '../../components/docs/KycFields'
import { EntryModal, entryState } from './AdvancePages'
import { EmployeeDetails, EmployeePapers, EmployeePhoto, IdFields } from './EmployeePapers'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { daysInMonth, monthLabel, thisMonth, todayIndia, todayText, WEEKDAYS } from '../../utils/dates'
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { downloadCsv } from '../../utils/csv'
import { registerColumns, registerRows } from '../../utils/attendanceRegister'
import { DESIGNATIONS } from '../../utils/employees'
import { PERMISSIONS } from '../../config/permissions'

// Adding employees and anything about salary needs the salary permission (the owner always has it).
const runsSalaries = (user) => can(user, PERMISSIONS.MANAGE_PAYROLL)
const payLabel = (e) => (!('salary' in e) ? '—' : e.salary == null ? 'Not confirmed' : e.payType === 'DAILY' ? `${formatINR(e.salary)} / day` : `${formatINR(e.salary)} / month`)

function usePropertyChoice() {
  const current = usePropertyStore((s) => s.currentPropertyId)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const [propertyId, setPropertyId] = useState(current || '')
  useEffect(() => {
    if (!propertyId && asArray(properties.data).length) setPropertyId(current || asArray(properties.data)[0]._id)
  }, [properties.data]) // eslint-disable-line react-hooks/exhaustive-deps
  return { properties: asArray(properties.data), propertyId, setPropertyId }
}

// ------------------------------------------------------------------ list

export function EmployeeListPage() {
  const user = useAuthStore((s) => s.user)
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [status, setStatus] = useState('ACTIVE')
  const query = useQuery({
    queryKey: ['employees', { current, status }],
    queryFn: () => employeeApi.list({ status, ...(current ? { propertyId: current } : {}) }),
  })
  const showPay = runsSalaries(user)

  return (
    <div>
      <PageHeader
        title="Employees"
        description="Cooks, guards, cleaners and everyone else on your payroll. Managers come here by themselves. To let someone use the app, invite them under Managers."
        actions={showPay ? <Link to="/employees/new"><Button><Plus size={16} aria-hidden="true" /> Add employee</Button></Link> : null}
      />
      <div className="mb-4 sm:max-w-xs">
        <Select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="ACTIVE">Working</option>
          <option value="LEFT">Left</option>
        </Select>
      </div>
      <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={asArray(query.data)}
        rowTo={(e) => `/employees/${e._id}`}
        emptyTitle="No employees yet"
        emptyDescription={showPay ? 'Add your first employee to start tracking attendance and salary.' : 'Ask the owner to add employees, or to let you add them.'}
        columns={[
          { key: 'name', header: 'Name' },
          { key: 'designation', header: 'Role', phone: 'sub' },
          { key: 'property', header: 'Property', phone: 'sub', render: (e) => e.property?.name },
          ...(showPay ? [{ key: 'salary', header: 'Pay', phone: 'line', render: payLabel }] : []),
          ...(showPay && status === 'LEFT' ? [{ key: 'toPay', header: 'Salary still to pay', phone: 'fact', render: (e) => ('toPay' in e ? formatINR(e.toPay) : '—') }] : []),
          { key: 'joinDate', header: 'Joined', render: (e) => formatDate(e.joinDate) },
          { key: 'status', header: 'Status', render: (e) => <Badge tone={e.status === 'ACTIVE' ? 'success' : 'neutral'}>{e.status === 'ACTIVE' ? 'Working' : 'Left'}</Badge> },
        ]}
      />
    </div>
  )
}

// ------------------------------------------------------------------ form

const EMPTY = { name: '', phone: '', designation: '', payType: 'MONTHLY', salary: '', weeklyOff: '0', joinDate: todayText(), address: '', dateOfBirth: '', emergencyName: '', emergencyPhone: '', idType: '', idNumber: '', notes: '' }
const Group = ({ title, note, children }) => <fieldset className="grid gap-4"><legend className="mb-3 font-display text-lg text-ink-950">{title}</legend>{note ? <p className="-mt-2 text-xs text-ink-600">{note}</p> : null}{children}</fieldset>

export function EmployeeFormPage({ mode }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const edit = mode === 'edit'
  // Whoever manages the team keeps the details and documents. Pay needs the salary permission.
  const pay = runsSalaries(useAuthStore((s) => s.user))
  const { properties, propertyId, setPropertyId } = usePropertyChoice()
  const existing = useQuery({ queryKey: ['employee', id], queryFn: () => employeeApi.get(id), enabled: edit })
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')
  const saved = existing.data

  // Filled once: adding a photo reloads the person, which must not wipe what is being typed.
  useEffect(() => {
    const e = existing.data
    if (!e) return
    setPropertyId(e.property?._id || e.property)
    setForm({ ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, e[k] == null ? '' : String(e[k])])), idNumber: '', payType: e.payType || 'MONTHLY' })
  }, [existing.data?._id]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (ev) => setForm({ ...form, [k]: ev.target.value })
  const save = useMutation({
    mutationFn: () => {
      const text = (k) => form[k].trim() || null
      const body = {
        name: form.name, phone: text('phone'), designation: form.designation, address: text('address'), dateOfBirth: form.dateOfBirth || null,
        emergencyName: text('emergencyName'), emergencyPhone: text('emergencyPhone'), idType: form.idType || null, notes: text('notes'),
        ...(form.idType && form.idNumber.trim() ? { idNumber: form.idNumber.trim() } : {}),
        ...(pay ? { propertyId, payType: form.payType, salary: form.salary === '' ? null : Number(form.salary), weeklyOff: form.weeklyOff === '' ? null : Number(form.weeklyOff), joinDate: form.joinDate } : {}),
      }
      return edit ? employeeApi.update(id, body) : employeeApi.create(body)
    },
    onSuccess: (e) => {
      for (const key of ['employee', 'employees', 'expense-employees']) qc.invalidateQueries({ queryKey: [key] })
      toast.success(edit ? 'Employee updated.' : 'Employee added. Now add the photo and documents.')
      navigate(edit ? `/employees/${id}` : `/employees/${e._id}/edit`, { replace: !edit })
    },
    onError: (e) => setError(e.errors?.[0]?.message || e.message),
  })

  if (edit && existing.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (edit && existing.error) return <p className="text-sm text-danger">{existing.error.message}</p>
  if (edit && !saved?.canEdit) return <p className="text-sm text-ink-600">You are not allowed to change employees here. Ask the owner.</p>

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <PageHeader title={edit ? 'Edit employee' : 'Add employee'} />
      {edit ? <EmployeePapers employee={saved} /> : null}
      <Card className="p-5 sm:p-6">
        <form className="grid gap-6" onSubmit={(e) => { e.preventDefault(); setError(''); if (!save.isPending) save.mutate() }}>
          <Group title="Work">
            {pay ? (
              <Field label="Property" required>
                <Select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} required>
                  {properties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </Select>
              </Field>
            ) : null}
            <Field label="Full name" required><Input value={form.name} onChange={set('name')} minLength={2} maxLength={100} required /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Mobile number"><Input value={form.phone} onChange={set('phone')} inputMode="tel" maxLength={20} /></Field>
              <Field label="Work" required>
                <Input list="designations" value={form.designation} onChange={set('designation')} minLength={2} maxLength={60} required />
                <datalist id="designations">{DESIGNATIONS.map((d) => <option key={d} value={d} />)}</datalist>
              </Field>
            </div>
          </Group>
          {pay ? (
            <Group title="Salary">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Paid">
                  <Select value={form.payType} onChange={set('payType')}>
                    <option value="MONTHLY">Fixed monthly salary</option>
                    <option value="DAILY">Per day worked</option>
                  </Select>
                </Field>
                <Field label={form.payType === 'DAILY' ? 'Rate per day (₹)' : 'Monthly salary (₹)'} hint="Leave empty if it is not confirmed yet.">
                  <Input type="number" inputMode="numeric" min="0" step="any" value={form.salary} onChange={set('salary')} />
                </Field>
                <Field label="Weekly off">
                  <Select value={form.weeklyOff} onChange={set('weeklyOff')}>
                    <option value="">None</option>
                    {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                  </Select>
                </Field>
                <Field label="Joining date" required><Input type="date" value={form.joinDate} onChange={set('joinDate')} required /></Field>
              </div>
            </Group>
          ) : null}
          <Group title="Personal details" note="Only the owner and managers who manage the team see these.">
            <IdFields form={form} set={set} last4={saved && saved.idType === form.idType ? saved.idLast4 : null} idTypes={ID_TYPES} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date of birth"><Input type="date" value={form.dateOfBirth} max={todayText()} onChange={set('dateOfBirth')} /></Field>
              <Field label="Address"><Input value={form.address} onChange={set('address')} maxLength={300} /></Field>
              <Field label="Family contact name"><Input value={form.emergencyName} onChange={set('emergencyName')} maxLength={100} /></Field>
              <Field label="Family contact number"><Input value={form.emergencyPhone} onChange={set('emergencyPhone')} inputMode="tel" maxLength={20} /></Field>
            </div>
            <Field label="Notes"><Input value={form.notes} onChange={set('notes')} maxLength={500} /></Field>
          </Group>
          {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
          <Button type="submit" loading={save.isPending} disabled={pay && !propertyId}>Save</Button>
        </form>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- detail

const STATUS_TONE = { PRESENT: 'bg-success-bg text-success', ABSENT: 'bg-danger-bg text-danger', HALF_DAY: 'bg-warning-bg text-warning', PAID_LEAVE: 'bg-info-bg text-info', WEEKLY_OFF: 'bg-ink-50 text-ink-600' }
const STATUS_SHORT = { PRESENT: 'P', ABSENT: 'A', HALF_DAY: 'H', PAID_LEAVE: 'L', WEEKLY_OFF: 'W' }

// The last day, and the salary that is still to be given.
function LeftModal({ employee, saving, onSave, onClose }) {
  const [day, setDay] = useState(employee.leftDate || todayIndia())
  const [due, setDue] = useState(employee.toPay ? String(employee.toPay) : '')
  return (
    <Modal open title={employee.status === 'LEFT' ? 'Leaving details' : 'Mark as left'} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="left-job" variant={employee.status === 'LEFT' ? undefined : 'danger'} loading={saving}>{employee.status === 'LEFT' ? 'Save' : 'Mark as left'}</Button></>}>
      <form id="left-job" className="grid gap-4" onSubmit={(ev) => { ev.preventDefault(); if (!saving) onSave({ leftDate: day, salaryDue: due === '' ? null : Number(due) }) }}>
        <Field label="Last working day" required><Input type="date" value={day} min={employee.joinDate} max={todayIndia()} onChange={(ev) => ev.target.value && setDay(ev.target.value)} required /></Field>
        <Field label="Salary still to pay (₹)" hint="All that is due to them today. Leave empty if nothing is due."><Input type="number" inputMode="numeric" min="0" step="any" value={due} onChange={(ev) => setDue(ev.target.value)} /></Field>
        <p className="text-sm text-ink-600">{employee.name} will not be on the attendance sheet or the salary list any more. To pay the rest: Expenses, Salary, then “Someone who left the job”. The amount comes down by itself as you pay.</p>
      </form>
    </Modal>
  )
}

export function EmployeeDetailPage() {
  const { id } = useParams()
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const owner = runsSalaries(user)
  const month = thisMonth()
  const employee = useQuery({ queryKey: ['employee', id], queryFn: () => employeeApi.get(id) })
  const records = useQuery({ queryKey: ['attendance-month', id, month], queryFn: () => attendanceApi.month({ employeeId: id, month }) })
  const adjustments = useQuery({ queryKey: ['adjustments', id], queryFn: () => payrollApi.adjustments({ employeeId: id }), enabled: owner })
  const [adjOpen, setAdjOpen] = useState(false)
  const [leftOpen, setLeftOpen] = useState(false)

  const removeAdj = useMutation({
    mutationFn: (adjId) => payrollApi.removeAdjustment(adjId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['adjustments', id] }),
    onError: (e) => toast.error(e.message),
  })
  const setStatus = useMutation({
    mutationFn: (body) => employeeApi.setStatus(id, body),
    onSuccess: () => { toast.success('Updated.'); setLeftOpen(false); for (const key of ['employee', 'employees', 'expense-employees']) qc.invalidateQueries({ queryKey: [key] }) },
    onError: (e) => toast.error(e.message),
  })

  if (employee.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (employee.error) return <p className="text-sm text-danger">{employee.error.message}</p>
  const e = employee.data
  const byDate = new Map(asArray(records.data).map((r) => [r.date, r.status]))
  const dim = daysInMonth(month)
  const open = asArray(adjustments.data).filter((a) => a.type === 'ADVANCE' && a.status === 'OPEN')
  const advanceDue = open.reduce((t, a) => t + a.amount - a.recoveredAmount, 0)

  return (
    <div className="grid gap-5">
      <PageHeader
        title={e.name}
        description={`${e.designation} · ${e.property?.name}`}
        actions={e.canEdit ? (
          <div className="flex flex-wrap gap-2">
            <Link to={`/employees/${id}/edit`}><Button>Edit</Button></Link>
            {owner && can(user, PERMISSIONS.ADD_EXPENSES) ? <Link to="/expenses/new" state={{ expense: { category: 'SALARY', propertyId: e.property?._id, employeeId: id } }}><Button variant="secondary">Add salary</Button></Link> : null}
            {owner ? (
              <Button variant="secondary" onClick={() => (e.status === 'ACTIVE' ? setLeftOpen(true) : setStatus.mutate({ status: 'ACTIVE' }))}>
                {e.status === 'ACTIVE' ? 'Mark as left' : 'Rejoin'}
              </Button>
            ) : null}
          </div>
        ) : null}
      />
      <EmployeePhoto employee={e} className="h-24 w-24" />
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-5"><p className="text-xs uppercase tracking-[0.14em] text-ink-400">Pay</p><p className="mt-1 font-display text-2xl">{owner ? payLabel(e) : '—'}</p></Card>
        <Card className="p-5"><p className="text-xs uppercase tracking-[0.14em] text-ink-400">Joined</p><p className="mt-1 font-display text-2xl">{formatDate(e.joinDate)}</p><p className="text-xs text-ink-600">{e.phone || 'No phone saved'}</p></Card>
        <Card className="p-5"><p className="text-xs uppercase tracking-[0.14em] text-ink-400">Weekly off</p><p className="mt-1 font-display text-2xl">{e.weeklyOff == null ? 'None' : WEEKDAYS[e.weeklyOff]}</p><Badge tone={e.status === 'ACTIVE' ? 'success' : 'neutral'}>{e.status === 'ACTIVE' ? 'Working' : `Left ${e.leftDate ? formatDate(e.leftDate) : ''}`}</Badge></Card>
      </div>

      {owner && e.status === 'LEFT' && 'toPay' in e ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div><p className="text-xs uppercase tracking-[0.14em] text-ink-400">Salary still to pay</p><p className="mt-1 font-display text-2xl">{formatINR(e.toPay)}</p></div>
          <Button variant="secondary" onClick={() => setLeftOpen(true)}>Change</Button>
        </Card>
      ) : null}

      {e.canEdit ? <EmployeeDetails employee={e} idTypes={ID_TYPES} /> : null}

      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl">This month's attendance</h2>
          <Link to="/attendance" className="text-sm text-brand hover:underline">Open attendance sheet</Link>
        </div>
        <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-10 lg:grid-cols-[repeat(15,minmax(0,1fr))]">
          {Array.from({ length: dim }, (_, i) => {
            const date = `${month}-${String(i + 1).padStart(2, '0')}`
            const s = byDate.get(date)
            return (
              <div key={date} title={s || 'No entry'} className={`grid h-10 place-items-center rounded-lg border border-line text-xs ${s ? STATUS_TONE[s] : 'text-ink-400'}`}>
                <span className="leading-none">{i + 1}</span>
                <span className="text-[10px] font-bold leading-none">{s ? STATUS_SHORT[s] : ''}</span>
              </div>
            )
          })}
        </div>
        <p className="mt-3 text-xs text-ink-600">P present · A absent · H half day · L paid leave · W weekly off. Days with no entry count as present for monthly salaries.</p>
      </Card>

      {owner ? (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl">Advances, deductions and bonuses</h2>
              <p className="text-sm text-ink-600">Advance still to recover: <strong className="text-ink-950">{formatINR(advanceDue)}</strong></p>
            </div>
            <Button size="sm" onClick={() => setAdjOpen(true)}>Add entry</Button>
          </div>
          <DataTable
            rows={asArray(adjustments.data)}
            emptyTitle="Nothing yet"
            columns={[
              { key: 'date', header: 'Date', render: (a) => formatDate(a.date) },
              { key: 'type', header: 'Type', phone: 'badge', render: (a) => <Badge tone={a.type === 'BONUS' ? 'success' : a.type === 'ADVANCE' ? 'warning' : 'danger'}>{a.type}</Badge> },
              { key: 'amount', header: 'Amount', phone: 'value', render: (a) => formatINR(a.amount) },
              { key: 'month', header: 'Of month', phone: 'fact', render: (a) => monthLabel(a.month) },
              { key: 'reason', header: 'Reason', phone: 'line', render: (a) => a.reason || '—' },
              { key: 'status', header: 'Status', phone: 'line', render: entryState },
              { key: 'x', header: '', render: (a) => (a.status === 'OPEN' && !a.recoveredAmount ? <button type="button" className="min-h-9 text-sm font-medium text-danger hover:underline" onClick={() => removeAdj.mutate(a._id)}>Remove</button> : null) },
            ]}
          />
        </Card>
      ) : null}

      {adjOpen ? <EntryModal employee={e} onClose={() => setAdjOpen(false)} /> : null}

      {leftOpen ? <LeftModal employee={e} saving={setStatus.isPending} onSave={(body) => setStatus.mutate({ status: 'LEFT', ...body })} onClose={() => setLeftOpen(false)} /> : null}
    </div>
  )
}

// ------------------------------------------------------------ attendance

const MARKS = [['PRESENT', 'P', 'Present'], ['ABSENT', 'A', 'Absent'], ['HALF_DAY', 'H', 'Half day'], ['PAID_LEAVE', 'L', 'Paid leave'], ['WEEKLY_OFF', 'W', 'Weekly off']]

export function AttendancePage() {
  const qc = useQueryClient()
  // Everyone on one list by default; a property can be picked to see only its people.
  const properties = asArray(useQuery({ queryKey: ['properties'], queryFn: propertyApi.list }).data)
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [propertyId, setPropertyId] = useState(current || '')
  useEffect(() => { setPropertyId(current || '') }, [current])
  const [date, setDate] = useState(todayText())
  const [marks, setMarks] = useState({})
  const [downloading, setDownloading] = useState(false)
  // The whole month of the chosen day, one column a day, for the chosen property or all of them.
  const downloadMonth = async () => {
    setDownloading(true)
    try {
      const register = await attendanceApi.register({ month: date.slice(0, 7), ...(propertyId ? { propertyId } : {}) })
      if (!register.rows.length) toast.error('Nobody worked in that month.')
      else downloadCsv(`attendance-${register.month}`, registerColumns(register), registerRows(register))
    } catch (e) { toast.error(e.message) } finally { setDownloading(false) }
  }
  const sheet = useQuery({
    queryKey: ['attendance', propertyId, date],
    queryFn: () => attendanceApi.sheet({ date, ...(propertyId ? { propertyId } : {}) }),
  })
  const rows = asArray(sheet.data)

  // A weekly off nobody marked yet is filled in as W, the way salaries count it.
  const offToday = (r) => r.weeklyOff === new Date(`${date}T00:00:00`).getDay()
  useEffect(() => setMarks(Object.fromEntries(rows.map((r) => [r.employeeId, r.status || (offToday(r) ? 'WEEKLY_OFF' : null)]))), [sheet.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: () => attendanceApi.save({ date, ...(propertyId ? { propertyId } : {}), entries: rows.map((r) => ({ employeeId: r.employeeId, status: marks[r.employeeId] || null })) }),
    onSuccess: () => { toast.success('Attendance saved.'); qc.invalidateQueries({ queryKey: ['attendance'] }); qc.invalidateQueries({ queryKey: ['attendance-month'] }) },
    onError: (e) => toast.error(e.message),
  })
  const count = (s) => rows.filter((r) => marks[r.employeeId] === s).length

  return (
    <div>
      <PageHeader title="Attendance" description="Mark who came today. Days left blank count as present for monthly salaries." actions={(
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={downloading} onClick={downloadMonth}>Download <span className="max-sm:hidden">{monthLabel(date.slice(0, 7))} (CSV)</span></Button>
          <Button className="max-sm:hidden" loading={save.isPending} disabled={!rows.length} onClick={() => save.mutate()}>Save attendance</Button>
        </div>
      )} />
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
        <Select aria-label="Property" className="max-sm:col-span-2" value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
          <option value="">All properties</option>
          {properties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </Select>
        <Input type="date" aria-label="Day" value={date} max={todayText()} onChange={(e) => setDate(e.target.value)} />
        <Button variant="secondary" disabled={!rows.length} onClick={() => setMarks(Object.fromEntries(rows.map((r) => [r.employeeId, marks[r.employeeId] === 'WEEKLY_OFF' ? 'WEEKLY_OFF' : 'PRESENT'])))}><span>Mark <span className="max-sm:hidden">everyone</span><span className="sm:hidden">all</span> present</span></Button>
      </div>
      {rows.length ? (
        <p className="mb-3 text-sm text-ink-600">
          {count('PRESENT')} present · {count('ABSENT')} absent · {count('HALF_DAY')} half day · {count('PAID_LEAVE')} on leave · {count('WEEKLY_OFF')} weekly off · {rows.length - MARKS.reduce((t, [s]) => t + count(s), 0)} not marked
        </p>
      ) : null}
      <Card className="divide-y divide-line">
        {sheet.isLoading ? <p className="p-5 text-sm text-ink-600">Loading…</p> : null}
        {!sheet.isLoading && !rows.length ? <p className="p-8 text-center text-sm text-ink-400">{propertyId ? 'No employees for this property yet.' : 'No employees yet.'} <Link to="/employees" className="text-brand hover:underline">Add employees</Link></p> : null}
        {rows.map((r) => (
          <div key={r.employeeId} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-medium text-ink-950">{r.name}</p>
              <p className="text-xs text-ink-600">{r.designation}{!propertyId && r.propertyName ? ` · ${r.propertyName}` : ''}{offToday(r) ? ' · weekly off today' : ''}</p>
            </div>
            <div className="flex w-full gap-1.5 sm:w-auto" role="group" aria-label={`Attendance for ${r.name}`}>
              {MARKS.map(([s, short, label]) => (
                <button
                  key={s}
                  type="button"
                  title={label}
                  aria-pressed={marks[r.employeeId] === s}
                  onClick={() => setMarks({ ...marks, [r.employeeId]: marks[r.employeeId] === s ? null : s })}
                  className={`h-11 flex-1 rounded-lg border text-sm sm:h-9 sm:w-9 sm:flex-none font-semibold transition ${marks[r.employeeId] === s ? `${STATUS_TONE[s]} border-current` : 'border-line text-ink-400 hover:border-ink-300'}`}
                >
                  {short}
                </button>
              ))}
            </div>
          </div>
        ))}
      </Card>
      <p className="mt-3 text-xs text-ink-600">P present · A absent · H half day · L paid leave · W weekly off. Tap a button again to clear it.</p>
      <SaveBar><Button size="lg" loading={save.isPending} disabled={!rows.length} onClick={() => save.mutate()}>Save attendance</Button></SaveBar>
    </div>
  )
}
