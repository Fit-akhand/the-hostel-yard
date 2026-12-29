import Expense from '../models/Expense.js'
import { LINKED_MESSAGE, linkedTo, recordEdit } from './expenseRecordService.js'
import { accountOf } from './accountsService.js'
import { assertOpenDays } from './monthLock.js'
import { editedPayer, payerFilter, resolvePayer } from './expensePayerService.js'
import { checkSalaryMonth, resolvePayee } from './expensePayeeService.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import StaffAssignment from '../models/StaffAssignment.js'

import { PERMISSIONS } from '../constants/permissions.js'
import { versionOf } from '../utils/accountRules.js'

// --------------------------------------------------
// ERROR
// --------------------------------------------------

const createError = (
  message,
  statusCode
) => {
  const error = new Error(message)

  error.statusCode = statusCode

  return error
}

// --------------------------------------------------
// PROPERTY ACCESS
// --------------------------------------------------

const checkExpenseAccess = async ({
  user,
  propertyId,
  permission,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  // BUSINESS OWNER
  if (
    user.role === 'BUSINESS_OWNER'
  ) {
    return
  }

  // PROPERTY MANAGER
  if (
    user.role === 'PROPERTY_MANAGER'
  ) {
    const assignment =
      await PropertyManagerAssignment.findOne({
        manager: user._id,
        property: propertyId,
        status: 'ACTIVE',
      })

    if (!assignment) {
      throw createError(
        'You are not assigned to this property.',
        403
      )
    }

    if (
      permission &&
      !assignment.permissions.includes(
        permission
      )
    ) {
      throw createError(
        'You do not have permission to perform this action.',
        403
      )
    }

    return
  }

  // STAFF
if (user.role === 'STAFF') {
  const assignment = await StaffAssignment.findOne({
    staff: user._id,
    property: propertyId,
    status: 'ACTIVE',
  })

  if (!assignment) {
    throw createError(
      'You are not assigned to this property.',
      403
    )
  }

  if (
    permission &&
    !assignment.permissions.includes(permission)
  ) {
    throw createError(
      'You do not have permission to perform this action.',
      403
    )
  }

  return
}

  throw createError(
    'You are not authorized to access expenses.',
    403
  )
}

// --------------------------------------------------
// VERIFY PROPERTY
// --------------------------------------------------

const getProperty = async ({
  user,
  propertyId,
}) => {
  const property =
    await Property.findOne({
      _id: propertyId,
      organization: user.organization,
    })

  if (!property) {
    throw createError(
      'Property not found.',
      404
    )
  }

  return property
}

// --------------------------------------------------
// CREATE EXPENSE
// --------------------------------------------------

export const createExpense = async ({
  user,
  expenseData,
}) => {
  const {
    propertyId,
    category,
    otherType,
    amount,
    paymentMethod,
    expenseDate,
    paidTo,
    employeeId,
    salaryMonth,
    paidBy,
    reference,
    description,
    receiptUrl,
  } = expenseData

  await getProperty({
    user,
    propertyId,
  })

  await checkExpenseAccess({
    user,
    propertyId,
    permission:
      PERMISSIONS.ADD_EXPENSES,
  })

  await assertOpenDays(propertyId, [expenseDate])
  const payer = await resolvePayer({ user, propertyId, method: paymentMethod, paidBy })
  const payee = category === 'SALARY' ? { ...(await resolvePayee({ user, propertyId, employeeId })), salaryMonth: checkSalaryMonth(salaryMonth, expenseDate) } : null

  const expense =
    await Expense.create({
      organization:
        user.organization,

      property:
        propertyId,

      category,

      otherType:
        category === 'OTHER' ? (otherType || null) : null,

      amount,

      paymentMethod,

      expenseDate,

      paidTo:
        paidTo || null,

      ...payee,

      ...payer,

      reference:
        reference || null,

      description:
        description || null,

      receiptUrl:
        receiptUrl || null,

      recordedBy:
        user._id,

      status: 'ACTIVE',
    })

  return expense
}

// --------------------------------------------------
// GET EXPENSES
// --------------------------------------------------

export const getExpenses = async ({
  user,
  propertyId,
  category,
  paymentMethod,
  status,
  paidBy,
  startDate,
  endDate,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  const filter = {
    organization:
      user.organization,
    ...payerFilter(paidBy),
  }

  if (propertyId) {
    filter.property =
      propertyId
  }

  if (category) {
    filter.category =
      category
  }

  if (paymentMethod) {
    filter.paymentMethod =
      paymentMethod
  }

  if (status) {
    filter.status =
      status
  }

  if (startDate || endDate) {
    filter.expenseDate = {}

    if (startDate) {
      filter.expenseDate.$gte =
        startDate
    }

    if (endDate) {
      filter.expenseDate.$lte =
        endDate
    }
  }

  // BUSINESS OWNER
  if (
    user.role === 'BUSINESS_OWNER'
  ) {
    return Expense.find(filter)
      .populate(
        'property',
        'name type city state'
      )
      .populate(
        'recordedBy',
        'name email role'
      )
      .populate(
        'voidedBy',
        'name email role'
      )
      .sort({
        expenseDate: -1,
        createdAt: -1,
      })
  }

  // PROPERTY MANAGER
  if (
    user.role === 'PROPERTY_MANAGER'
  ) {
    const assignments =
      await PropertyManagerAssignment.find({
        manager: user._id,
        status: 'ACTIVE',
      }).select('property permissions')

    const allowedProperties =
      assignments
        .filter((assignment) =>
          assignment.permissions.includes(
            PERMISSIONS.VIEW_EXPENSES
          )
        )
        .map(
          (assignment) =>
            assignment.property
        )

    if (
      allowedProperties.length === 0
    ) {
      return []
    }

    if (
      propertyId &&
      !allowedProperties.some((id) => String(id) === String(propertyId))
    ) {
      throw createError(
        'You are not authorized to view expenses for this property.',
        403
      )
    }

    filter.property = propertyId || {
      $in: allowedProperties,
    }

    return Expense.find(filter)
      .populate(
        'property',
        'name type city state'
      )
      .populate(
        'recordedBy',
        'name email role'
      )
      .populate(
        'voidedBy',
        'name email role'
      )
      .sort({
        expenseDate: -1,
        createdAt: -1,
      })
  }

  // STAFF
if (user.role === 'STAFF') {
  const assignments =
    await StaffAssignment.find({
      staff: user._id,
      status: 'ACTIVE',
    }).select('property permissions')

  const allowedProperties =
    assignments
      .filter((assignment) =>
        assignment.permissions.includes(
          PERMISSIONS.VIEW_EXPENSES
        )
      )
      .map(
        (assignment) =>
          assignment.property
      )

  if (
    allowedProperties.length === 0
  ) {
    throw createError(
      'You are not authorized to view expenses.',
      403
    )
  }

  if (
    propertyId &&
    !allowedProperties.some((id) => String(id) === String(propertyId))
  ) {
    throw createError(
      'You are not authorized to view expenses for this property.',
      403
    )
  }

  filter.property = propertyId || {
    $in: allowedProperties,
  }

  return Expense.find(filter)
    .populate(
      'property',
      'name type city state'
    )
    .populate(
      'recordedBy',
      'name email role'
    )
    .populate(
      'voidedBy',
      'name email role'
    )
    .sort({
      expenseDate: -1,
      createdAt: -1,
    })
}

  throw createError(
    'You are not authorized to view expenses.',
    403
  )
}

// --------------------------------------------------
// GET EXPENSE BY ID
// --------------------------------------------------

export const getExpenseById = async ({
  user,
  expenseId,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  const expense =
    await Expense.findOne({
      _id: expenseId,
      organization:
        user.organization,
    })
      .populate(
        'property',
        'name type address city state pincode status'
      )
      .populate(
        'recordedBy',
        'name email role'
      )
      .populate(
        'voidedBy',
        'name email role'
      )

  if (!expense) {
    throw createError(
      'Expense not found.',
      404
    )
  }

  await checkExpenseAccess({
    user,
    propertyId:
      expense.property._id,
    permission:
      PERMISSIONS.VIEW_EXPENSES,
  })

  const linked = await linkedTo(expense)
  return { ...expense.toObject(), linked, account: await accountOf(expense) }
}

// --------------------------------------------------
// UPDATE EXPENSE
// --------------------------------------------------

export const updateExpense = async ({
  user,
  expenseId,
  expenseData,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  const expense =
    await Expense.findOne({
      _id: expenseId,
      organization:
        user.organization,
    })

  if (!expense) {
    throw createError(
      'Expense not found.',
      404
    )
  }

  if (
    expense.status === 'VOIDED'
  ) {
    throw createError(
      'A voided expense cannot be updated.',
      409
    )
  }

  await checkExpenseAccess({
    user,
    propertyId:
      expense.property,
    permission:
      PERMISSIONS.EDIT_EXPENSES,
  })

  const allowedFields = [
    'category',
    'otherType',
    'amount',
    'paymentMethod',
    'expenseDate',
    'paidTo',
    'reference',
    'description',
    'receiptUrl',
  ]

  const changes = Object.fromEntries(
    allowedFields
      .filter((field) => expenseData[field] !== undefined)
      .map((field) => [field, expenseData[field] === '' ? null : expenseData[field]])
  )

  const linked = await linkedTo(expense)
  if (linked && ((changes.amount !== undefined && changes.amount !== expense.amount) || (changes.category !== undefined && changes.category !== expense.category))) {
    throw createError(LINKED_MESSAGE[linked], 409)
  }

  // A salary names an employee. An old one without a name can still be corrected in other ways.
  const category = changes.category ?? expense.category
  let payee = null
  if (category !== 'SALARY') {
    if (expense.paidToEmployee) payee = { paidToEmployee: null }
    if (expense.salaryMonth) changes.salaryMonth = null
  } else if (!linked) {
    const chosen = expenseData.employeeId
    if (chosen ? chosen !== String(expense.paidToEmployee) : chosen === null || expense.category !== 'SALARY') {
      payee = await resolvePayee({ user, propertyId: expense.property, employeeId: chosen })
      changes.paidTo = payee.paidTo
    } else if (expense.paidToEmployee) delete changes.paidTo
    if (expenseData.salaryMonth !== undefined || expense.category !== 'SALARY' || (expense.salaryMonth && changes.expenseDate)) {
      changes.salaryMonth = checkSalaryMonth(expenseData.salaryMonth === undefined ? expense.salaryMonth : expenseData.salaryMonth, changes.expenseDate ?? expense.expenseDate)
    }
  }

  const payer = await editedPayer({
    user, expense, method: changes.paymentMethod, paidBy: expenseData.paidBy,
    touched: changes.paymentMethod !== undefined || expenseData.paidBy !== undefined,
  })
  if (payer) changes.paidByName = payer.paidByName

  const before = { version: versionOf(expense), day: expense.expenseDate }
  recordEdit(expense, user, changes)
  if (payer) Object.assign(expense, payer)
  if (payee) expense.paidToEmployee = payee.paidToEmployee
  Object.assign(expense, changes)
  // A missing transaction number or note may still be added to a closed month. Its money may not change.
  if (versionOf(expense) !== before.version) await assertOpenDays(expense.property, [before.day, expense.expenseDate])

  await expense.save()

  return expense
}

// --------------------------------------------------
// VOID EXPENSE
// --------------------------------------------------

export const voidExpense = async ({
  user,
  expenseId,
  reason,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  const expense =
    await Expense.findOne({
      _id: expenseId,
      organization:
        user.organization,
    })

  if (!expense) {
    throw createError(
      'Expense not found.',
      404
    )
  }

  if (
    expense.status === 'VOIDED'
  ) {
    throw createError(
      'Expense is already voided.',
      409
    )
  }

  await checkExpenseAccess({
    user,
    propertyId:
      expense.property,
    permission:
      PERMISSIONS.REMOVE_EXPENSES,
  })

  const linked = await linkedTo(expense)
  if (linked) throw createError(LINKED_MESSAGE[linked], 409)
  await assertOpenDays(expense.property, [expense.expenseDate])

  expense.history.push({ field: 'status', from: 'ACTIVE', to: 'VOIDED', by: user._id, byName: user.name })

  expense.status =
    'VOIDED'

  expense.voidedBy =
    user._id

  expense.voidedAt =
    new Date()

  expense.voidReason =
    reason

  await expense.save()

  return expense
}

// --------------------------------------------------
// DELETE EXPENSE
// --------------------------------------------------
//
// Intentionally disabled for now.
//
// Financial records should be voided instead of
// permanently deleted.
//
// --------------------------------------------------