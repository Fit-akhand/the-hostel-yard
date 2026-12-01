export const EXPENSE_CATEGORIES = ['ELECTRICITY', 'WATER', 'INTERNET', 'FOOD', 'MAINTENANCE', 'SALARY', 'CLEANING', 'SUPPLIES', 'TAX', 'MARKETING', 'OTHER']
export const EXPENSE_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER']
export const expenseWords = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())
