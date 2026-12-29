export const EXPENSE_CATEGORIES = ['ELECTRICITY', 'WIFI', 'VEGETABLES', 'MILK', 'GAS', 'GROCERY', 'MAINTENANCE', 'SALARY', 'CLEANING', 'OTHER']
export const EXPENSE_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER']
export const isOnlineMethod = (method) => ['UPI', 'BANK_TRANSFER', 'CARD'].includes(method)
export const expenseWords = (value) => {
  if (value === 'WIFI') return 'WiFi'
  if (value === 'UPI') return 'UPI'
  return String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())
}
