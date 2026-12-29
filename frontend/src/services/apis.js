import { apiClient, asArray, pickData, pickList, unwrap } from './apiClient'

function flattenKeys(keys) {
  if (!keys.length) return []
  if (keys.length === 1 && Array.isArray(keys[0])) return keys[0]
  return keys
}

const get = async (url, params, ...keys) =>
  pickData(unwrap(await apiClient.get(url, { params })), ...flattenKeys(keys))

const getList = async (url, params, ...keys) =>
  pickList(unwrap(await apiClient.get(url, { params })), ...flattenKeys(keys))

const mutate = async (method, url, body, ...keys) =>
  pickData(unwrap(await apiClient[method](url, body)), ...flattenKeys(keys))

// A payment that was sent but never answered (network gone, time ran out) may still have been saved. Sending the
// same payment again uses the same key, so the server gives back the saved one and does not make a second.
const unanswered = new Map()
const newKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
const sendPayment = async (url, body, ...keys) => {
  const same = JSON.stringify([url, body])
  if (!unanswered.has(same)) unanswered.set(same, newKey())
  try {
    const response = await apiClient.post(url, body, { headers: { 'Idempotency-Key': unanswered.get(same) } })
    unanswered.delete(same)
    return pickData(unwrap(response), ...flattenKeys(keys))
  } catch (error) {
    if (error.status >= 400 && error.status < 500) unanswered.delete(same)
    throw error
  }
}

export const propertyApi = {
  list: () => getList('/properties', undefined, 'properties'),
  cards: () => getList('/properties/cards', undefined, 'properties'),
  get: (id) => get(`/properties/${id}`, undefined, 'property'),
  create: (body) => mutate('post', '/properties', body, 'property'),
  update: (id, body) => mutate('put', `/properties/${id}`, body, 'property'),
  deactivate: (id) => mutate('patch', `/properties/${id}/deactivate`, {}, 'property'),
}

export const idCheckApi = {
  status: () => get('/id-check/status'),
  pan: (body) => mutate('post', '/id-check/pan', body),
  startAadhaar: (body) => mutate('post', '/id-check/aadhaar', body),
  aadhaarResult: (id) => get(`/id-check/aadhaar/${id}`),
}

export const roomApi = {
  map: (params) => get('/rooms/map', params),
  addFloor: (body) => mutate('post', '/rooms/floors', body),
  removeFloor: (propertyId, floor) => apiClient.delete(`/rooms/floors/${propertyId}/${floor}`).then((r) => pickData(unwrap(r))),
  list: (params) => getList('/rooms', params, 'rooms'),
  get: (id) => get(`/rooms/${id}`, undefined, 'room'),
  create: (body) => mutate('post', '/rooms', body, 'room'),
  update: (id, body) => mutate('put', `/rooms/${id}`, body, 'room'),
  deactivate: (id) => apiClient.delete(`/rooms/${id}`).then(unwrap),
  remove: (id) => apiClient.delete(`/rooms/${id}/permanent`).then((r) => pickData(unwrap(r))),
}

export const bedApi = {
  listByProperty: (params) => getList('/beds', params, 'beds'),
  listByRoom: (roomId, params) => getList(`/beds/room/${roomId}`, params, 'beds'),
  get: (id) => get(`/beds/${id}`, undefined, 'bed'),
  create: (roomId, body) => mutate('post', `/beds/room/${roomId}`, body, 'bed'),
  update: (id, body) => mutate('put', `/beds/${id}`, body, 'bed'),
  deactivate: (id) => apiClient.delete(`/beds/${id}`).then(unwrap),
  fillRoom: (roomId) => mutate('post', `/beds/room/${roomId}/fill`, {}),
  remove: (id) => apiClient.delete(`/beds/${id}/permanent`).then((r) => pickData(unwrap(r))),
}

export const tenantApi = {
  list: (params) => getList('/tenants', params, 'tenants'),
  cards: (params) => getList('/tenants/cards', params, 'tenants'),
  get: (id) => get(`/tenants/${id}`, undefined, 'tenant'),
  create: (body) => mutate('post', '/tenants', body, 'tenant'),
  update: (id, body) => mutate('put', `/tenants/${id}`, body, 'tenant'),
  notice: (id, body) => mutate('post', `/tenants/${id}/notice`, body, 'tenant'),
  moveOut: (id, body) => mutate('post', `/tenants/${id}/move-out`, body, 'tenant'),
  invite: (id, body = {}) => mutate('post', `/tenants/${id}/invite`, body, 'invitationLink'),
  cancelNotice: (id) => mutate('post', `/tenants/${id}/notice/cancel`, {}, 'tenant'),
  acceptInvite: (body) => apiClient.post('/tenants/accept-invitation', body).then(unwrap),
}

export const allocationApi = {
  list: (params) => getList('/allocations', params, 'allocations'),
  get: (id) => get(`/allocations/${id}`, undefined, 'allocation'),
  create: (body) => mutate('post', '/allocations', body, 'allocation'),
  end: (id, body) => mutate('post', `/allocations/${id}/end`, body, 'allocation'),
  shift: (body) => mutate('post', '/allocations/shift', body, 'allocation'),
  // Someone who already lives in the property: bed, rent cycle, rent, security and the rent that is due.
  addExisting: (body) => mutate('post', '/allocations/existing', body),
  checkImport: (body) => apiClient.post('/allocations/import/check', body, { timeout: 120000 }).then((r) => pickData(unwrap(r))),
  saveImport: (body) => apiClient.post('/allocations/import', body, { timeout: 120000 }).then((r) => pickData(unwrap(r))),
}

export const bookingApi = {
  list: (params) => get('/bookings', params),
  beds: (params) => get('/bookings/beds', params),
  // What you may do with bookings, per property.
  access: () => get('/bookings/access'),
  upi: (propertyId) => get('/bookings/upi', { propertyId }),
  saveDetails: (id, body) => mutate('put', `/bookings/${id}/details`, body),
  upload: (id, kind, file) => upload(`/bookings/${id}/documents`, kind, file),
  removeDocument: (id, docId) => apiClient.delete(`/bookings/${id}/documents/${docId}`).then((r) => pickData(unwrap(r))),
  fileUrl: (id, docId) => `${apiClient.defaults.baseURL}/bookings/${id}/documents/${docId}/file`,
  get: (id) => get(`/bookings/${id}`),
  create: (body) => mutate('post', '/bookings', body),
  update: (id, body) => mutate('patch', `/bookings/${id}`, body),
  addReceipt: (id, body) => mutate('post', `/bookings/${id}/receipts`, body),
  confirm: (id) => mutate('patch', `/bookings/${id}/confirm`, {}),
  cancel: (id, body) => mutate('patch', `/bookings/${id}/cancel`, body),
  moveIn: (id, body) => mutate('post', `/bookings/${id}/move-in`, body),
  remove: (id) => apiClient.delete(`/bookings/${id}`).then((r) => pickData(unwrap(r))),
}

export const agreementApi = {
  ending: (params) => get('/agreements/ending', params),
  requests: (params) => get('/agreements/requests', params),
  requestFor: (tenantId) => get(`/agreements/requests/tenant/${tenantId}`),
  decline: (id, reason) => mutate('post', `/agreements/requests/${id}/decline`, { reason }),
  previewRenewal: (tenantId, months) => mutate('post', `/agreements/renewal/${tenantId}/preview`, { months }),
  renew: (tenantId, months) => mutate('post', `/agreements/renewal/${tenantId}`, { months }),
}

export const myExtensionApi = {
  get: () => get('/me/extension'),
  ask: (body) => mutate('post', '/me/extension', body),
  withdraw: (id) => mutate('post', `/me/extension/${id}/withdraw`, {}),
}

export const onboardingApi = {
  incomplete: (params) => get('/onboarding', params),
  get: (tenantId) => get(`/onboarding/${tenantId}`),
  collectDeposit: (tenantId, body) => mutate('post', `/onboarding/${tenantId}/deposit-payments`, body),
}

export const rentApi = {
  plans: (params) => getList('/rent/plans', params, 'rentPlans'),
  createPlan: (body) => mutate('post', '/rent/plans', body, 'rentPlan'),
  saveTenantPlan: (tenantId, body) => mutate('put', `/rent/tenant/${tenantId}/plan`, body),
  generateDue: (planId, body) => mutate('post', `/rent/plans/${planId}/due`, body, 'rentDue'),
  generateMonthly: (body) => mutate('post', '/rent/dues/generate', body),
  dues: (params) => getList('/rent/dues', params, 'dues'),
  duesPage: (params) => get('/rent/dues', params),
  toRemind: (params) => get('/rent/reminders', params),
  remind: (tenantIds) => mutate('post', '/rent/reminders', { tenantIds }),
  dueMonths: (params) => get('/rent/dues/months', params),
  due: (id) => get(`/rent/dues/${id}`, undefined, 'due'),
  paymentInfo: (dueId) => get(`/rent/dues/${dueId}/payment-info`, undefined, 'paymentInfo'),
}

export const paymentApi = {
  recordedReferences: () => get('/payments/recorded-references'),
  collectable: (params) => get('/payments/collectable', params),
  list: (params) => getList('/payments', params, 'payments'),
  listPage: (params) => get('/payments', params),
  get: (id) => get(`/payments/${id}`, undefined, 'payment'),
  create: (body) => sendPayment('/payments', body, 'payment'),
  verify: (id) => mutate('post', `/payments/${id}/verify`, {}, 'payment'),
  collectMany: (body) => sendPayment('/payments/collect-many', body),
  adjustDue: (dueId, body) => mutate('post', `/payments/dues/${dueId}/adjust`, body),
  fromSecurity: (dueId, body) => mutate('post', `/payments/dues/${dueId}/from-security`, body),
  utr: (reference) => get('/payments/utr', { reference }),
  reject: (id, body) => mutate('post', `/payments/${id}/reject`, body, 'payment'),
  correct: (id, body) => mutate('patch', `/payments/${id}/correct`, body),
  remove: (id, body) => mutate('post', `/payments/${id}/remove`, body),
  proofUrl: (id) => `${apiClient.defaults.baseURL}/payments/${id}/proof`,
  addProof: (id, file) => {
    const form = new FormData()
    form.append('file', file)
    return apiClient.post(`/payments/${id}/proof`, form, { headers: { 'Content-Type': undefined }, timeout: 60000 }).then((r) => pickData(unwrap(r)))
  },
  tenantSummary: () => get('/payments/tenant/summary', undefined, 'information'),
  tenantCreate: (body) => sendPayment('/payments/tenant', body, 'payment'),
  tenantHistory: async (params) => {
    const payload = unwrap(await apiClient.get('/payments/tenant/history', { params }))
    const data = payload.data || payload
    return {
      ...data,
      payments: asArray(data, 'payments'),
    }
  },
}

export const paymentSettingsApi = {
  get: (propertyId) => get(`/payment-settings/property/${propertyId}`, undefined, 'paymentSettings'),
  create: (propertyId, body) =>
    mutate('post', `/payment-settings/property/${propertyId}`, body, 'paymentSettings'),
  update: (propertyId, body) =>
    mutate('put', `/payment-settings/property/${propertyId}`, body, 'paymentSettings'),
  enable: (propertyId) =>
    mutate('patch', `/payment-settings/property/${propertyId}/enable`, {}, 'paymentSettings'),
  disable: (propertyId) =>
    mutate('patch', `/payment-settings/property/${propertyId}/disable`, {}, 'paymentSettings'),
  applyToAll: (propertyId) => mutate('post', `/payment-settings/property/${propertyId}/apply-all`, {}),
  uploadQr: (propertyId, file) => {
    const form = new FormData()
    form.append('file', file)
    return apiClient.post(`/payment-settings/property/${propertyId}/qr`, form, { headers: { 'Content-Type': undefined }, timeout: 60000 }).then((r) => pickData(unwrap(r)))
  },
  removeQr: (propertyId) => apiClient.delete(`/payment-settings/property/${propertyId}/qr`).then((r) => pickData(unwrap(r))),
  history: (propertyId) => get(`/payment-settings/property/${propertyId}/history`),
}

export const expenseApi = {
  list: (params) => getList('/expenses', params, 'expenses'),
  summary: (params) => get('/expenses/summary', params),
  report: (params) => get('/expenses/report', params),
  payers: (propertyId) => get('/expenses/payers', { propertyId }),
  employees: (propertyId) => get('/expenses/employees', { propertyId }),
  payerNames: () => get('/expenses/payer-names'),
  get: (id) => get(`/expenses/${id}`, undefined, 'expense'),
  create: (body) => mutate('post', '/expenses', body, 'expense'),
  update: (id, body) => mutate('put', `/expenses/${id}`, body, 'expense'),
  void: (id, body) => mutate('post', `/expenses/${id}/void`, body, 'expense'),
  billUrl: (id) => `${apiClient.defaults.baseURL}/expenses/${id}/bill`,
  addBill: (id, file) => {
    const form = new FormData()
    form.append('file', file)
    return apiClient.post(`/expenses/${id}/bill`, form, { headers: { 'Content-Type': undefined }, timeout: 60000 }).then((r) => pickData(unwrap(r)))
  },
}

// The things in a resident's room. `stage` is moveIn or moveOut.
export const checklistApi = {
  get: (tenantId) => get(`/checklists/${tenantId}`),
  mine: () => get('/checklists/me'),
  answer: (body) => mutate('post', '/checklists/me/answer', body),
  save: (tenantId, stage, body) => mutate('put', `/checklists/${tenantId}/${stage === 'moveIn' ? 'move-in' : 'move-out'}`, body),
  photoUrl: (tenantId, stage, itemId) => `${apiClient.defaults.baseURL}/checklists/${tenantId}/${stage}/${itemId}/photo`,
  addPhoto: (tenantId, stage, itemId, file) => {
    const form = new FormData()
    form.append('file', file)
    return apiClient.post(`/checklists/${tenantId}/${stage}/${itemId}/photo`, form, { headers: { 'Content-Type': undefined }, timeout: 60000 }).then((r) => pickData(unwrap(r)))
  },
}

export const complaintApi = {
  assignees: (id) => get(`/complaints/${id}/assignees`),
  list: async (params) => {
    const payload = unwrap(await apiClient.get('/complaints', { params }))
    return asArray(payload, 'complaints')
  },
  get: async (id) => {
    const payload = unwrap(await apiClient.get(`/complaints/${id}`))
    return payload.complaint || payload.data?.complaint || payload.data
  },
  create: async (body) => {
    const payload = unwrap(await apiClient.post('/complaints', body))
    return payload.complaint || payload.data?.complaint
  },
  update: async (id, body) => {
    const payload = unwrap(await apiClient.patch(`/complaints/${id}`, body))
    return payload.complaint || payload.data?.complaint
  },
  assign: async (id, body) => {
    const payload = unwrap(await apiClient.post(`/complaints/${id}/assign`, body))
    return payload.complaint || payload.data?.complaint
  },
  changeStatus: async (id, body) => {
    const payload = unwrap(await apiClient.post(`/complaints/${id}/status`, body))
    return payload.complaint || payload.data?.complaint
  },
  remove: (id) => apiClient.delete(`/complaints/${id}`).then(unwrap),
  answer: (id, body) => mutate('post', `/complaints/${id}/answer`, body, 'complaint'),
  message: (id, text) => mutate('post', `/complaints/${id}/messages`, { text }, 'complaint'),
  photoUrl: (id, eventId) => `${apiClient.defaults.baseURL}/complaints/${id}/photo/${eventId}`,
  addPhoto: (id, file, text) => {
    const form = new FormData()
    form.append('file', file)
    if (text) form.append('text', text)
    return apiClient.post(`/complaints/${id}/photo`, form, { headers: { 'Content-Type': undefined }, timeout: 60000 }).then((r) => pickData(unwrap(r), 'complaint'))
  },
}

export const announcementApi = {
  list: async (params) => {
    const payload = unwrap(await apiClient.get('/announcements', { params }))
    return asArray(payload, 'announcements')
  },
  get: async (id) => {
    const payload = unwrap(await apiClient.get(`/announcements/${id}`))
    return payload.announcement || payload.data?.announcement
  },
  create: async (body) => {
    const payload = unwrap(await apiClient.post('/announcements', body))
    return payload.announcement || payload.data?.announcement
  },
  update: async (id, body) => {
    const payload = unwrap(await apiClient.patch(`/announcements/${id}`, body))
    return payload.announcement || payload.data?.announcement
  },
  publish: async (id, body) => {
    const payload = unwrap(await apiClient.post(`/announcements/${id}/publish`, body || {}))
    return payload.announcement || payload.data?.announcement
  },
  cancel: async (id, body) => {
    const payload = unwrap(await apiClient.post(`/announcements/${id}/cancel`, body || {}))
    return payload.announcement || payload.data?.announcement
  },
  remove: (id) => apiClient.delete(`/announcements/${id}`).then(unwrap),
}

export const managerApi = {
  cards: (params) => get('/managers/cards', params),
  activity: (id) => get(`/managers/${id}/activity`),
  invite: (body) => apiClient.post('/managers/invitations', body).then((r) => r.data.data || r.data),
  getInvitation: (token) =>
    apiClient.get(`/managers/invitations/${token}`).then((r) => r.data.data || r.data),
  activate: (token, body) =>
    apiClient.post(`/managers/invitations/${token}/activate`, body).then((r) => r.data.data || r.data),
  updatePermissions: (managerId, propertyId, body) =>
    apiClient
      .patch(`/managers/${managerId}/properties/${propertyId}/permissions`, body)
      .then((r) => r.data.data || r.data),
  list: () => get('/managers'),
  get: (id) => get(`/managers/${id}`, undefined, 'manager'),
  update: (id, body) => mutate('put', `/managers/${id}`, body, 'manager'),
  setStatus: (id, status) => mutate('patch', `/managers/${id}/status`, { status }, 'manager'),
  assign: (id, body) => mutate('post', `/managers/${id}/properties`, body, 'manager'),
  unassign: (id, propertyId) => apiClient.delete(`/managers/${id}/properties/${propertyId}`).then(unwrap),
  resendInvitation: (invitationId) => mutate('post', `/managers/invitations/${invitationId}/resend`, {}),
  reinvite: (managerId) => mutate('post', `/managers/${managerId}/reinvite`, {}),
  cancelInvitation: (invitationId) => apiClient.delete(`/managers/invitations/${invitationId}`).then(unwrap),
}

export const notificationApi = {
  list: async (params) => {
    const payload = unwrap(await apiClient.get('/notifications', { params }))
    return {
      ...payload,
      notifications: asArray(payload, 'notifications'),
      unreadCount: Number(payload.unreadCount ?? payload.data?.unreadCount ?? 0) || 0,
    }
  },
  unreadCount: async () => {
    const payload = unwrap(await apiClient.get('/notifications/unread-count'))
    return Number(payload.unreadCount ?? payload.data?.unreadCount ?? 0) || 0
  },
  get: async (id) => {
    const payload = unwrap(await apiClient.get(`/notifications/${id}`))
    return payload.notification || payload.data?.notification
  },
  markRead: (id) => apiClient.patch(`/notifications/${id}/read`).then(unwrap),
  markAll: () => apiClient.patch('/notifications/read-all').then(unwrap),
  remove: (id) => apiClient.delete(`/notifications/${id}`).then(unwrap),
}

export const dashboardApi = {
  home: (params) => get('/dashboard/home', params),
  overview: async (params) => {
    const payload = unwrap(await apiClient.get('/dashboard/overview', { params }))
    return payload.data || payload
  },
}

export const reportApi = {
  summary: (params) => get('/reports/summary', params),
  occupancy: async (params) => asArray(unwrap(await apiClient.get('/reports/occupancy', { params })).data),
  rent: async (params) => asArray(unwrap(await apiClient.get('/reports/rent', { params })).data),
  payments: async (params) => asArray(unwrap(await apiClient.get('/reports/payments', { params })).data),
  expenses: async (params) => asArray(unwrap(await apiClient.get('/reports/expenses', { params })).data),
  complaints: async (params) => asArray(unwrap(await apiClient.get('/reports/complaints', { params })).data),
  tenants: async (params) => asArray(unwrap(await apiClient.get('/reports/tenants', { params })).data),
  bookings: async (params) => asArray(unwrap(await apiClient.get('/reports/bookings', { params })).data),
}

export const notificationSettingsApi = {
  get: () => get('/notification-settings'),
  update: (body) => mutate('put', '/notification-settings', body),
  test: (body) => mutate('post', '/notification-settings/test', body),
  runNow: () => mutate('post', '/notification-settings/run-now', {}),
  logs: (params) => getList('/notification-settings/logs', { limit: 50, ...params }, 'logs'),
}

const sendFile = (url, file, fields = {}) => {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) form.append(key, value)
  form.append('file', file)
  return apiClient.post(url, form, { headers: { 'Content-Type': undefined }, timeout: 60000 }).then((r) => pickData(unwrap(r)))
}

export const employeeApi = {
  list: (params) => getList('/employees', params, 'employees'),
  get: (id) => get(`/employees/${id}`, undefined, 'employee'),
  create: (body) => mutate('post', '/employees', body, 'employee'),
  update: (id, body) => mutate('put', `/employees/${id}`, body, 'employee'),
  setStatus: (id, body) => mutate('patch', `/employees/${id}/status`, body, 'employee'),
  photoUrl: (id, version) => `${apiClient.defaults.baseURL}/employees/${id}/photo?v=${encodeURIComponent(version || '')}`,
  documentUrl: (id, documentId) => `${apiClient.defaults.baseURL}/employees/${id}/documents/${documentId}`,
  setPhoto: (id, file) => sendFile(`/employees/${id}/photo`, file),
  removePhoto: (id) => apiClient.delete(`/employees/${id}/photo`).then(unwrap),
  addDocument: (id, file, kind, label) => sendFile(`/employees/${id}/documents`, file, { kind, ...(label ? { label } : {}) }),
  removeDocument: (id, documentId) => apiClient.delete(`/employees/${id}/documents/${documentId}`).then(unwrap),
}

export const attendanceApi = {
  sheet: (params) => getList('/attendance', params, 'sheet'),
  save: (body) => mutate('put', '/attendance', body),
  month: (params) => getList('/attendance/month', params, 'records'),
  register: (params) => get('/attendance/register', params),
}

export const payrollApi = {
  list: (params) => get('/payroll', params),
  due: (params) => get('/payroll/due', params, 'due'),
  generate: (body) => mutate('post', '/payroll/generate', body),
  get: (id) => get(`/payroll/${id}`, undefined, 'payroll'),
  pay: (id, body) => mutate('post', `/payroll/${id}/pay`, body, 'payroll'),
  adjustments: (params) => getList('/payroll/adjustments', params, 'adjustments'),
  addAdjustment: (body) => mutate('post', '/payroll/adjustments', body, 'adjustment'),
  removeAdjustment: (id) => apiClient.delete(`/payroll/adjustments/${id}`).then(unwrap),
}

export const receiptApi = {
  get: (paymentId) => get(`/receipts/${paymentId}`, undefined, 'receipt'),
}

export const gatewayApi = {
  config: () => get('/gateway/config'),
  createOrder: (rentDueId) => mutate('post', '/gateway/orders', { rentDueId }),
  confirm: (body) => mutate('post', '/gateway/confirm', body),
}

export const financeSettingsApi = {
  get: () => get('/finance-settings', undefined, 'settings'),
  update: (body) => mutate('put', '/finance-settings', body, 'settings'),
}

// The cash each manager holds.
// Accountants: the owner's list, and the link they open to join.
export const accountantApi = {
  list: () => get('/accountants'),
  add: (body) => mutate('post', '/accountants', body),
  link: (id) => mutate('post', `/accountants/${id}/link`, {}),
  setProperties: (id, propertyIds) => mutate('put', `/accountants/${id}/properties`, { propertyIds }),
  setActive: (id, active) => mutate('put', `/accountants/${id}/active`, { active }),
  remove: (id) => apiClient.delete(`/accountants/${id}`).then(unwrap),
  getInvitation: (token) => get(`/accountants/invitations/${token}`),
  activate: (token, body) => mutate('post', `/accountants/invitations/${token}/activate`, body),
}

// The accountant's work: what is checked, asked and counted.
export const accountsApi = {
  home: (params) => get('/accounts/home', params),
  people: (params) => get('/accounts/people', params),
  expenses: (params) => get('/accounts/expenses', params),
  expense: (id) => get(`/accounts/expenses/${id}`),
  billUrl: (id) => `${apiClient.defaults.baseURL}/accounts/expenses/${id}/bill`,
  check: (entries) => mutate('post', '/accounts/expenses/check', { entries }),
  uncheck: (id) => mutate('post', `/accounts/expenses/${id}/uncheck`, {}),
  cash: (params) => get('/accounts/cash', params),
  cashOf: (userId) => get(`/accounts/cash/${userId}`),
  count: (userId, body) => mutate('post', `/accounts/cash/${userId}/counts`, body),
  bank: (params) => get('/accounts/bank', params),
  addBankAccount: (body) => mutate('post', '/accounts/bank/accounts', body),
  updateBankAccount: (id, body) => mutate('put', `/accounts/bank/accounts/${id}`, body),
  saveStatement: (body) => mutate('post', '/accounts/bank/statements', body),
  removeStatement: (id) => apiClient.delete(`/accounts/bank/statements/${id}`).then(unwrap),
  bankLine: (id) => get(`/accounts/bank/lines/${id}`),
  linkBankLine: (id, keys) => mutate('post', `/accounts/bank/lines/${id}/link`, { keys }),
  explainBankLine: (id, body) => mutate('post', `/accounts/bank/lines/${id}/explain`, body),
  resetBankLine: (id) => mutate('post', `/accounts/bank/lines/${id}/reset`, {}),
  months: (params) => get('/accounts/months', params),
  month: (month, propertyId) => get(`/accounts/months/${month}/${propertyId}`),
  monthExport: (month, params) => get(`/accounts/months/${month}/export`, params),
  monthStep: (month, step, body) => mutate('post', `/accounts/months/${month}/${step}`, body),
  questions: (params) => get('/accounts/questions', params),
  ask: (body) => mutate('post', '/accounts/questions', body),
  answer: (id, body) => mutate('post', `/accounts/questions/${id}/answer`, body),
  closeQuestion: (id) => mutate('post', `/accounts/questions/${id}/close`, {}),
}

// The end of a day at each property.
export const dayApi = {
  list: (params) => get('/days', params),
  one: (day, propertyId) => get(`/days/${day}/${propertyId}`),
  close: (day, propertyId, body) => mutate('post', `/days/${day}/${propertyId}/close`, body),
}

export const cashApi = {
  list: () => get('/cash'),
  book: (userId) => get(`/cash/${userId}`),
  start: (userId, body) => mutate('put', `/cash/${userId}/start`, body),
  handOver: (body) => mutate('post', '/cash/handovers', body),
  answer: (id, body) => mutate('post', `/cash/handovers/${id}/answer`, body),
  cancel: (id) => mutate('post', `/cash/handovers/${id}/cancel`, {}),
}

export const depositApi = {
  list: (params) => getList('/deposits', params, 'deposits'),
  forTenant: (tenantId) => get(`/deposits/tenant/${tenantId}`, undefined, 'deposit'),
  save: (tenantId, body) => mutate('put', `/deposits/tenant/${tenantId}`, body, 'deposit'),
  proofUrl: (tenantId) => `${apiClient.defaults.baseURL}/deposits/tenant/${tenantId}/proof`,
  addProof: (tenantId, file) => {
    const form = new FormData()
    form.append('file', file)
    return apiClient.post(`/deposits/tenant/${tenantId}/proof`, form, { headers: { 'Content-Type': undefined }, timeout: 60000 }).then((r) => pickData(unwrap(r)))
  },
  preview: (tenantId, deductions, keepSecurity) => get(`/deposits/tenant/${tenantId}/preview`, { deductions: JSON.stringify(deductions), ...(keepSecurity ? { keepSecurity: 'true' } : {}) }),
  adjustRequests: (params) => get('/deposits/adjust-requests', params),
  approveAdjust: (id, body) => mutate('post', `/deposits/adjust-requests/${id}/approve`, body),
  declineAdjust: (id, reason) => mutate('post', `/deposits/adjust-requests/${id}/decline`, { reason }),
  settle: (tenantId, body) => mutate('post', `/deposits/tenant/${tenantId}/settle`, body, 'deposit'),
}

// Uploads one file with its kind. The browser sets the multipart boundary itself.
const upload = async (url, kind, file) => {
  const form = new FormData()
  form.append('kind', kind)
  form.append('file', file)
  return pickData(unwrap(await apiClient.post(url, form, { headers: { 'Content-Type': undefined }, timeout: 60000 })))
}

export const kycApi = {
  get: (tenantId) => get(`/tenants/${tenantId}/kyc`),
  save: (tenantId, body) => mutate('put', `/tenants/${tenantId}/kyc`, body),
  upload: (tenantId, kind, file) => upload(`/tenants/${tenantId}/kyc/documents`, kind, file),
  remove: (tenantId, docId) => apiClient.delete(`/tenants/${tenantId}/kyc/documents/${docId}`).then((r) => pickData(unwrap(r))),
  fileUrl: (tenantId, docId) => `${apiClient.defaults.baseURL}/tenants/${tenantId}/kyc/documents/${docId}/file`,
  review: (tenantId, body) => mutate('post', `/tenants/${tenantId}/kyc/review`, body),
  police: (tenantId, body) => mutate('put', `/tenants/${tenantId}/kyc/police`, body),
  link: (tenantId, body = {}) => mutate('post', `/tenants/${tenantId}/link`, body),
  previewAgreement: (tenantId, terms) => mutate('post', `/tenants/${tenantId}/agreement/preview`, terms ? { terms } : {}),
  createAgreement: (tenantId, terms) => mutate('post', `/tenants/${tenantId}/agreement`, { terms }),
}

export const documentApi = {
  list: (params) => getList('/documents', params),
  summary: (params) => get('/documents/summary', params),
  get: (id) => get(`/documents/${id}`),
  countersign: (id, body) => mutate('post', `/documents/${id}/countersign`, body),
  signInPerson: (id, body) => mutate('post', `/documents/${id}/sign-in-person`, body),
  cancel: (id, reason) => mutate('post', `/documents/${id}/cancel`, { reason }),
}

export const templateApi = {
  get: (kind) => get(`/document-templates/${kind}`),
  save: (kind, body) => mutate('put', `/document-templates/${kind}`, body),
  reset: (kind) => apiClient.delete(`/document-templates/${kind}`).then((r) => pickData(unwrap(r))),
}

export const foodMenuApi = {
  get: (propertyId) => get(`/food-menu/${propertyId}`),
  save: (propertyId, body) => mutate('put', `/food-menu/${propertyId}`, body),
  count: (propertyId, day) => get(`/food-menu/${propertyId}/count`, { day }),
}

export const enquiryApi = {
  list: (params) => get('/enquiries', params),
  get: (id) => get(`/enquiries/${id}`),
  create: (body) => mutate('post', '/enquiries', body),
  update: (id, body) => mutate('patch', `/enquiries/${id}`, body),
  remove: (id) => mutate('delete', `/enquiries/${id}`),
  referrals: (params) => get('/enquiries/referrals', params),
  applyReferral: (id) => mutate('post', `/enquiries/${id}/referral/apply`, {}),
  payReferral: (id, body) => mutate('post', `/enquiries/${id}/referral/pay`, body),
  addVisit: (id, body) => mutate('post', `/enquiries/${id}/visits`, body),
  updateVisit: (id, visitId, body) => mutate('patch', `/enquiries/${id}/visits/${visitId}`, body),
}

export const listingApi = {
  list: () => get('/listings'),
  save: (propertyId, body) => mutate('put', `/listings/${propertyId}`, body),
}

// The resident's own profile picture, and the team's view of it.
export const pictureApi = {
  info: () => get('/auth/me/photo/info'),
  mineUrl: () => `${apiClient.defaults.baseURL}/auth/me/photo`,
  // The date in the address makes a new picture show at once.
  residentUrl: (tenantId, at) => `${apiClient.defaults.baseURL}/tenants/${tenantId}/profile-picture${at ? `?v=${encodeURIComponent(at)}` : ''}`,
  save: (file) => {
    const form = new FormData()
    form.append('file', file)
    return apiClient.post('/auth/me/photo', form, { headers: { 'Content-Type': undefined }, timeout: 60000 }).then((r) => pickData(unwrap(r)))
  },
  remove: () => apiClient.delete('/auth/me/photo').then((r) => pickData(unwrap(r))),
}

// Signed-in resident (tenant portal).
export const residentApi = {
  dashboard: () => get('/me/dashboard'),
  tenancy: () => get('/me/tenancy'),
  giveNotice: (body) => mutate('post', '/me/notice', body),
  withdrawNotice: () => mutate('post', '/me/notice/withdraw', {}),
  deletionRequest: () => get('/me/deletion-request'),
  askDeletion: (body) => mutate('post', '/me/deletion-request', body),
  withdrawDeletion: (id) => mutate('post', `/me/deletion-request/${id}/withdraw`, {}),
  securityAdjust: () => get('/me/security-adjust'),
  askSecurityAdjust: (body) => mutate('post', '/me/security-adjust', body),
  withdrawSecurityAdjust: (id) => mutate('post', `/me/security-adjust/${id}/withdraw`, {}),
  foodMenu: () => get('/me/food-menu'),
  meals: () => get('/me/meals'),
  saveMeals: (body) => mutate('put', '/me/meals', body),
}

// Resident form and documents: the same calls for the tenant portal (/me) and for a private link
// (/public/resident/:token).
export const residentDocsApi = (base) => ({
  base,
  profile: () => get(`${base}/profile`),
  save: (body) => mutate('put', `${base}/kyc`, body),
  fileUrl: (docId) => `${apiClient.defaults.baseURL}${base}/kyc/documents/${docId}/file`,
  submit: (body) => mutate('post', `${base}/kyc/submit`, body),
  document: (docId) => get(`${base}/documents/${docId}`),
  sign: (docId, body) => mutate('post', `${base}/documents/${docId}/sign`, body),
})

export const publicApi = {
  organization: (orgSlug) => get(`/public/stays/${orgSlug}`),
  property: (orgSlug, slug) => get(`/public/stays/${orgSlug}/${slug}`),
  enquire: (orgSlug, slug, body) => mutate('post', `/public/stays/${orgSlug}/${slug}/enquiries`, body),
  reserve: (orgSlug, slug, form) => apiClient.post(`/public/stays/${orgSlug}/${slug}/reservations`, form, { headers: { 'Content-Type': undefined }, timeout: 60000 }).then((r) => pickData(unwrap(r))),
  reservation: (token) => get(`/public/reservation/${token}`),
  reservationPhotoUrl: (token) => `${apiClient.defaults.baseURL}/public/reservation/${token}/photo`,
}

// Monthly price, deposit and facilities. Only the owner changes them.
export const pricingApi = {
  get: (propertyId) => get(`/pricing/property/${propertyId}`),
  saveProperty: (propertyId, body) => mutate('put', `/pricing/property/${propertyId}`, body),
  saveRoom: (roomId, body) => mutate('put', `/pricing/room/${roomId}`, body),
  residents: (propertyId) => get(`/pricing/property/${propertyId}/residents`),
  applyToResidents: (propertyId, residents) => mutate('post', `/pricing/property/${propertyId}/residents`, { confirm: true, residents }),
  history: (propertyId) => get(`/pricing/property/${propertyId}/history`),
}

// Rent taken in advance.
export const advanceApi = {
  mine: () => get('/advances/me'),
  forTenant: (tenantId) => get(`/advances/tenant/${tenantId}`),
  record: (tenantId, body) => mutate('post', `/advances/tenant/${tenantId}`, body),
  update: (id, body) => mutate('patch', `/advances/${id}`, body),
  refund: (id, body) => mutate('post', `/advances/${id}/refund`, body),
  cancel: (id, reason) => mutate('post', `/advances/${id}/cancel`, { reason }),
}

// Online reservations waiting to be checked.
export const reservationApi = {
  list: (params) => get('/reservations', params),
  approve: (id, body) => mutate('post', `/reservations/${id}/approve`, body),
  reject: (id, reason) => mutate('post', `/reservations/${id}/reject`, { reason }),
  photoUrl: (id) => `${apiClient.defaults.baseURL}/reservations/${id}/photo`,
}

export const changeLogApi = {
  list: (params) => get('/change-log', params),
  problems: () => get('/change-log/problems'),
}

// Residents who asked for their account to be deleted.
export const deletionApi = {
  list: () => get('/deletion-requests'),
  approve: (id, body) => mutate('post', `/deletion-requests/${id}/approve`, body),
  decline: (id, reason) => mutate('post', `/deletion-requests/${id}/decline`, { reason }),
}

// The look-only support sign-in.
export const maintenanceApi = {
  overview: () => get('/maintenance'),
  accounts: () => get('/maintenance/accounts'),
  set: (id, active) => mutate('post', `/maintenance/${id}`, { active }),
}

// Guest passes at the gate (owner, manager, staff).
export const guestPassApi = {
  list: (params) => get('/guest-passes', params),
  createAtGate: (body) => mutate('post', '/guest-passes', body),
  verify: (code) => mutate('post', '/guest-passes/verify', { code }),
  gate: (propertyId) => get(`/guest-passes/gate/${propertyId}`),
  resetGate: (propertyId) => mutate('post', `/guest-passes/gate/${propertyId}/reset`, {}),
  checkIn: (id) => mutate('post', `/guest-passes/${id}/check-in`, {}),
  checkOut: (id) => mutate('post', `/guest-passes/${id}/check-out`, {}),
  cancel: (id) => mutate('post', `/guest-passes/${id}/cancel`, {}),
}

// A signed-in resident's own guests.
export const myGuestApi = {
  list: () => get('/me/guests'),
  invite: (body) => mutate('post', '/me/guests', body),
  decide: (id, body) => mutate('post', `/me/guests/${id}/decision`, body),
  cancel: (id) => mutate('post', `/me/guests/${id}/cancel`, {}),
}

// The platform admin's kill switch. Only the admin account may read or change it; /status is open to any sign-in.
export const platformApi = {
  status: () => get('/platform/status'),
  overview: () => get('/platform'),
  setSystem: (system, note) => mutate('post', '/platform/system', { system, ...(note ? { note } : {}) }),
  setFeature: (key, on, note) => mutate('post', '/platform/feature', { key, on, ...(note ? { note } : {}) }),
}

// No sign-in: the gate QR form, the visitor's pass and the resident's approval link.
export const publicGuestApi = {
  gate: (code) => get(`/public/visit/${code}`),
  request: (code, body) => mutate('post', `/public/visit/${code}`, body),
  pass: (token) => get(`/public/pass/${token}`),
  approval: (token) => get(`/public/approve/${token}`),
  decide: (token, body) => mutate('post', `/public/approve/${token}`, body),
}
