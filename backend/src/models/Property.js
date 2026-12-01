import mongoose from 'mongoose'

const propertySchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    type: {
      type: String,
      enum: [
        'PG',
        'HOSTEL',
        'HOTEL',
        'FLAT',
        'OTHER',
      ],
      required: true,
    },

    address: {
      type: String,
      required: true,
      trim: true,
    },

    city: {
      type: String,
      required: true,
      trim: true,
    },

    state: {
      type: String,
      required: true,
      trim: true,
    },

    pincode: {
      type: String,
      required: true,
      trim: true,
    },

    // Printed as a QR code at the gate: visitors open it to ask a resident for a guest pass.
    visitorCode: {
      type: String,
      trim: true,
      maxlength: 20,
      default: undefined,
      index: { unique: true, sparse: true },
    },

    // Floors added before they have rooms. Floors with rooms show anyway.
    // Set by the owner. A room may have its own; see utils/priceRules.js.
    pricing: {
      monthlyRent: { type: Number, min: 0, default: null },
      deposit: { type: Number, min: 0, default: null },
    },

    facilities: {
      type: [{ type: String, trim: true, maxlength: 40 }],
      default: [],
    },

    floors: {
      type: [Number],
      default: [],
    },

    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE',
    },
  },
  {
    timestamps: true,
  }
)

const Property = mongoose.model(
  'Property',
  propertySchema
)

export default Property