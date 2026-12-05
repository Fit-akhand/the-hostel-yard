import mongoose from 'mongoose'

const paymentSettingsSchema = new mongoose.Schema(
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
    },

    upiId: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },

    accountName: {
      type: String,
      trim: true,
      maxlength: 150,
      default: null,
    },

    qrImageUrl: {
      type: String,
      trim: true,
      default: null,
    },

    // The QR picture uploaded by the owner, kept as a small image inside the settings.
    qrImageData: {
      type: String,
      default: null,
    },

    qrImagePublicId: {
      type: String,
      trim: true,
      default: null,
    },

    // Bank account for transfers. Money goes straight to this account.
    bank: {
      holder: { type: String, trim: true, maxlength: 100, default: null },
      accountNumber: { type: String, trim: true, maxlength: 18, default: null },
      ifsc: { type: String, trim: true, uppercase: true, maxlength: 11, default: null },
      bankName: { type: String, trim: true, maxlength: 100, default: null },
    },

    paymentInstructions: {
      type: String,
      trim: true,
      maxlength: 500,
      default: 'Scan the QR and pay your rent.',
    },

    isEnabled: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
)

paymentSettingsSchema.index(
  {
    property: 1,
  },
  {
    unique: true,
  }
)

paymentSettingsSchema.index({
  organization: 1,
  property: 1,
})

const PaymentSettings = mongoose.model(
  'PaymentSettings',
  paymentSettingsSchema
)

export default PaymentSettings