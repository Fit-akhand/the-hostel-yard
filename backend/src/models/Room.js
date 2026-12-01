import mongoose from 'mongoose'

const roomSchema = new mongoose.Schema(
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

    roomNumber: {
      type: String,
      required: true,
      trim: true,
      maxlength: 20,
    },

    floor: {
      type: Number,
      required: true,
      min: 0,
    },

    type: {
      type: String,
      enum: [
        'SINGLE',
        'DOUBLE',
        'TRIPLE',
        'DORMITORY',
      ],
      required: true,
    },

    capacity: {
      type: Number,
      required: true,
      min: 1,
    },

    // This room's own price and facilities, set by the owner. Empty means the property's apply.
    pricing: {
      monthlyRent: { type: Number, min: 0, default: null },
      deposit: { type: Number, min: 0, default: null },
    },

    facilities: {
      type: [{ type: String, trim: true, maxlength: 40 }],
      default: [],
    },

    status: {
      type: String,
      enum: [
        'ACTIVE',
        'MAINTENANCE',
        'INACTIVE',
      ],
      default: 'ACTIVE',
    },

    // Set when it was deleted but has past records: hidden everywhere, kept for history.
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
)

roomSchema.index(
  {
    property: 1,
    roomNumber: 1,
  },
  {
    unique: true,
  }
)

const Room = mongoose.model(
  'Room',
  roomSchema
)

export default Room