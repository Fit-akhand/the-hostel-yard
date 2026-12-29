import mongoose from 'mongoose'

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },

    // No e-mail is stored as no field at all. A stored null would count as a value in the unique index, so a
    // second person without an e-mail (a manager or staff member added by phone) could not be created.
    email: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true,
      set: (value) => (typeof value === 'string' && value.trim() ? value : undefined),
    },

    passwordHash: {
      type: String,
      select: false,
    },

    role: {
      type: String,
      enum: [
        'BUSINESS_OWNER',
        'LANDLORD',
        'PROPERTY_MANAGER',
        'STAFF',
        'TENANT',
        // Checks the accounts of the properties the owner chose, and nothing else (utils/accountRules.js).
        'ACCOUNTANT',
        // Look-only support access, created by a script. The owner can switch it off.
        'MAINTENANCE',
        // The platform admin, above the owner. Made by a script; the owner cannot see or change it.
        'PLATFORM_ADMIN',
      ],
      required: true,
    },

    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
    },

    profilePhoto: {
      type: String,
      default: null,
    },

    profilePicture: {
      type: new mongoose.Schema({ storage: String, publicId: String, resourceType: String, format: String, fileId: mongoose.Schema.Types.ObjectId, mimeType: String, bytes: Number }, { _id: false }),
      default: undefined,
      select: false,
    },

    profilePictureAt: {
      type: Date,
      default: null,
    },

    isPhoneVerified: {
      type: Boolean,
      default: false,
    },

    isEmailVerified: {
      type: Boolean,
      default: false,
    },

    tokenVersion: {
      type: Number,
      default: 0,
    },

    status: {
      type: String,
      enum: [
        'INVITED',
        'PENDING_VERIFICATION',
        'ACTIVE',
        'SUSPENDED',
        'DEACTIVATED',
      ],
      default: 'PENDING_VERIFICATION',
    },

    // Shared guest accounts used by the public demo login. They are read-only.
    isDemo: {
      type: Boolean,
      default: false,
      index: true,
    },

    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
)

const User = mongoose.model('User', userSchema)

export default User