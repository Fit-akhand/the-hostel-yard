import mongoose from 'mongoose'

const allocationSchema = new mongoose.Schema(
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

    tenant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },

    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      required: true,
      index: true,
    },

    bed: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Bed',
      required: true,
      index: true,
    },

    startDate: {
      type: Date,
      required: true,
    },

    endDate: {
      type: Date,
      default: null,
    },

    status: {
      type: String,
      enum: [
        'ACTIVE',
        'ENDED',
      ],
      default: 'ACTIVE',
      index: true,
    },

    notes: {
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

allocationSchema.index({
  organization: 1,
  tenant: 1,
  status: 1,
})

// The database itself refuses a second person on a bed, or a second bed for a person. Ended stays are not limited.
allocationSchema.index(
  { organization: 1, bed: 1 },
  { unique: true, partialFilterExpression: { status: 'ACTIVE' }, name: 'uniq_active_bed_allocation' }
)

allocationSchema.index(
  { organization: 1, tenant: 1 },
  { unique: true, partialFilterExpression: { status: 'ACTIVE' }, name: 'uniq_active_tenant_allocation' }
)

// Says so in plain words, wherever the stay was being saved.
allocationSchema.post('save', (error, doc, next) => {
  if (error?.code !== 11000) return next(error)
  next(Object.assign(
    new Error(error.keyPattern?.bed ? 'This bed is already allocated.' : 'Tenant already has an active bed allocation.'),
    { statusCode: 409 }
  ))
})

allocationSchema.index({
  property: 1,
  status: 1,
})

const Allocation = mongoose.model(
  'Allocation',
  allocationSchema
)

export default Allocation