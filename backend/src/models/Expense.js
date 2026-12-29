import mongoose from 'mongoose'
import { privatePhoto } from './privatePhoto.js'

const expenseSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },

    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Property',
      required: true,
      index: true,
    },

    category: {
      type: String,
      enum: [
        'ELECTRICITY',
        'WATER',
        'INTERNET',
        'WIFI',
        'FOOD',
        'VEGETABLES',
        'MILK',
        'GAS',
        'GROCERY',
        'MAINTENANCE',
        'SALARY',
        'CLEANING',
        'SUPPLIES',
        'TAX',
        'MARKETING',
        'OTHER',
      ],
      required: true,
      index: true,
    },

    otherType: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null,
    },

    amount: {
      type: Number,
      required: true,
      min: 1,
    },

    paymentMethod: {
      type: String,
      enum: [
        'CASH',
        'UPI',
        'BANK_TRANSFER',
        'CARD',
        'OTHER',
      ],
      required: true,
    },

    expenseDate: {
      type: Date,
      required: true,
    },

    // Who or where the money went.
    paidTo: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null,
    },

    // The employee a salary was paid to. `paidTo` keeps the name as it was then.
    paidToEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },

    // The month a salary or an advance is for (YYYY-MM). The money still counts on the day it was paid.
    salaryMonth: { type: String, match: /^\d{4}-(0[1-9]|1[0-2])$/, default: null },

    // Whose money it was: the fixed name for online payments, or the person who spent the cash. The name is kept as
    // it was then. The links are set for a manager (their cash book) or an employee; the owner has neither.
    paidByName: { type: String, trim: true, maxlength: 120, default: null },
    paidByUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    paidByEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },

    // The UTR or transaction number of an online payment.
    reference: { type: String, trim: true, maxlength: 100, default: null },

    // The photo of the bill. Read only through the signed-in route that checks who is asking.
    bill: { type: privatePhoto, default: undefined, select: false },
    hasBill: { type: Boolean, default: false },

    // Set when Payroll or a referral wrote this expense.
    source: {
      type: String,
      enum: ['PAYROLL', 'REFERRAL', null],
      default: null,
    },

    // Every change after saving: the old value, the new value, who and when.
    history: [
      {
        _id: false,
        field: { type: String, required: true },
        from: { type: mongoose.Schema.Types.Mixed, default: null },
        to: { type: mongoose.Schema.Types.Mixed, default: null },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        byName: { type: String, default: '' },
        at: { type: Date, default: Date.now },
      },
    ],

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },

    receiptUrl: {
      type: String,
      trim: true,
      default: null,
    },

    receiptPublicId: {
      type: String,
      trim: true,
      default: null,
    },

    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    status: {
      type: String,
      enum: [
        'ACTIVE',
        'VOIDED',
      ],
      default: 'ACTIVE',
      index: true,
    },

    voidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    voidedAt: {
      type: Date,
      default: null,
    },

    voidReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },
  },
  {
    timestamps: true,
  }
)

expenseSchema.index({
  organization: 1,
  property: 1,
  expenseDate: -1,
})

expenseSchema.index({
  property: 1,
  category: 1,
  status: 1,
})

const Expense = mongoose.model(
  'Expense',
  expenseSchema
)

export default Expense