import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { propertyApi } from '../../services/apis'
import { Button, Card, Field, Input, PageHeader, Select } from '../../components/ui'
import { toast } from '../../store/toastStore'
import { fieldErrors } from '../../services/apiClient'
import { useAuthStore } from '../../store/authStore'
import { authApi } from '../../services/authApi'
import { Modal } from '../../components/modals/Modal'
import { MyProfilePicture } from '../../components/people/ProfilePicture'

const TYPES = ['PG', 'HOSTEL', 'HOTEL', 'FLAT', 'OTHER']

export function PropertyFormPage({ mode }) {
  const { propertyId } = useParams()
  const navigate = useNavigate()
  const existing = useQuery({
    queryKey: ['property', propertyId],
    queryFn: () => propertyApi.get(propertyId),
    enabled: mode === 'edit' && Boolean(propertyId),
  })
  const [form, setForm] = useState({ name: '', type: 'HOSTEL', address: '', city: '', state: '', pincode: '' })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')

  useEffect(() => {
    if (existing.data) {
      setForm({
        name: existing.data.name || '',
        type: existing.data.type || 'HOSTEL',
        address: existing.data.address || '',
        city: existing.data.city || '',
        state: existing.data.state || '',
        pincode: existing.data.pincode || '',
      })
    }
  }, [existing.data])

  const mutation = useMutation({
    mutationFn: (body) => (mode === 'edit' ? propertyApi.update(propertyId, body) : propertyApi.create(body)),
    onSuccess: (property) => {
      toast.success(mode === 'edit' ? 'Property updated successfully.' : 'Property created successfully.')
      navigate(`/properties/${property._id || propertyId}`)
    },
    onError: (err) => {
      setErrors(fieldErrors(err))
      setError(err.message)
    },
  })

  function submit(e) {
    e.preventDefault()
    mutation.mutate(form)
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={mode === 'edit' ? 'Edit property' : 'Create property'} />
      <Card className="p-6">
        <form className="grid gap-4" onSubmit={submit}>
          <Field label="Name" required error={errors.name}>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Type" required>
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          </Field>
          <Field label="Address" required error={errors.address}>
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="City" required error={errors.city}>
              <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </Field>
            <Field label="State" required error={errors.state}>
              <Input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
            </Field>
            <Field label="Pincode" required error={errors.pincode}>
              <Input value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} />
            </Field>
          </div>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => navigate(-1)}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              Save
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}

function Item({ label, value }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-[0.14em] text-ink-400">{label}</dt>
      <dd className="mt-1">{value}</dd>
    </div>
  )
}

export function OrganizationPage() {
  const user = useAuthStore((s) => s.user)
  return (
    <div>
      <PageHeader
        title="Organization"
        description="Organization records are created during owner setup. There is no organization update API."
      />
      <Card className="p-6">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Item label="Signed-in owner" value={user?.name} />
          <Item label="Email" value={user?.email || '—'} />
          <Item label="Phone" value={user?.phone} />
          <Item label="Organization ID" value={String(user?.organization || '—')} />
          <Item label="Role" value={user?.role?.replaceAll('_', ' ')} />
          <Item label="Status" value={user?.status} />
        </dl>
      </Card>
    </div>
  )
}

export function ProfilePage() {
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(user?.name || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [password, setPassword] = useState('')
  const isResident = user?.role === 'TENANT'
  const phoneChanged = isResident && phone.trim() !== (user?.phone || '')

  const save = useMutation({
    mutationFn: () => authApi.updateMe({ name: name.trim(), ...(phoneChanged ? { phone: phone.trim(), currentPassword: password } : {}) }),
    onSuccess: (updated) => {
      if (updated) setUser(updated)
      toast.success('Profile updated.')
      setPassword('')
      setEditing(false)
    },
    onError: (err) => toast.error(err.message),
  })

  return (
    <div className="grid max-w-xl gap-4">
      <PageHeader
        title="Profile"
        actions={
          !user?.isDemo && !user?.isMaintenance ? (
            <Button variant="secondary" onClick={() => { setName(user?.name || ''); setPhone(user?.phone || ''); setPassword(''); setEditing(true) }}>
              Edit profile
            </Button>
          ) : null
        }
      />

      {!user?.isDemo && !user?.isMaintenance ? <MyProfilePicture name={user?.name} /> : null}

      <Card className="p-6">
        <dl className="grid gap-4">
          <Item label="Name" value={user?.name} />
          <Item label="Email" value={user?.email || '—'} />
          <Item label="Phone" value={user?.phone} />
          <Item label="Role" value={user?.role?.replaceAll('_', ' ')} />
        </dl>
      </Card>

      {editing ? (
        <Modal
          open
          title="Edit profile"
          onClose={() => setEditing(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
              <Button type="submit" form="edit-profile-form" loading={save.isPending} disabled={name.trim().length < 2 || (phoneChanged && (phone.replace(/\D/g, '').length < 10 || !password))}>
                Save changes
              </Button>
            </>
          }
        >
          <form
            id="edit-profile-form"
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate()
            }}
          >
            <MyProfilePicture name={name || user?.name} />
            <Field label="Name" required>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
            </Field>
            {isResident ? (
              <>
                <Field label="Mobile number" hint="You sign in with this number. Changing it moves your sign-in to the new number.">
                  <Input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} />
                </Field>
                {phoneChanged ? (
                  <Field label="Current password" required hint="Needed to change your mobile number.">
                    <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                  </Field>
                ) : null}
              </>
            ) : (
              <Field label="Phone" hint="Mobile number cannot be changed here.">
                <Input value={user?.phone || ''} disabled />
              </Field>
            )}
          </form>
        </Modal>
      ) : null}
    </div>
  )
}
