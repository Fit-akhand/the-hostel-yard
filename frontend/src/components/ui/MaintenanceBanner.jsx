import { useQuery } from '@tanstack/react-query'
import { Eye } from 'lucide-react'
import { maintenanceApi } from '../../services/apis'
import { useAuthStore } from '../../store/authStore'
import { setViewAs } from '../../utils/viewAs'
import { asArray } from '../../utils/collections'

const ROLE = { PROPERTY_MANAGER: 'Manager', STAFF: 'Staff', TENANT: 'Resident' }
// A full reload, so nothing loaded for one view is shown in another.
const view = (id, role) => { setViewAs(id); window.location.assign(role === 'TENANT' ? '/tenant' : '/dashboard') }

export function MaintenanceBanner() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const query = useQuery({ queryKey: ['maintenance-accounts'], queryFn: maintenanceApi.accounts, enabled: Boolean(user?.isMaintenance), staleTime: 5 * 60 * 1000 })
  if (!user?.isMaintenance) return null
  const accounts = asArray(query.data?.accounts)

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 border-b border-line bg-brand-soft px-4 py-2 text-center text-xs text-ink-800">
      <span className="inline-flex items-center gap-1.5 font-semibold text-brand"><Eye size={14} /> Maintenance view: look only</span>
      <label className="inline-flex items-center gap-1.5">
        View as
        <select
          className="max-w-[12rem] rounded-lg border border-line bg-card px-2 py-1 text-xs text-ink-950"
          value={user.viewingAs?.id || ''}
          onChange={(e) => view(e.target.value, accounts.find((a) => a.id === e.target.value)?.role)}
        >
          <option value="">Owner</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{ROLE[a.role]}: {a.name}</option>)}
        </select>
      </label>
      <button type="button" onClick={() => { setViewAs(''); logout() }} className="font-semibold text-brand underline-offset-4 hover:underline">Sign out</button>
    </div>
  )
}
