import mongoose from 'mongoose'
import { privatePhoto } from './privatePhoto.js'

// A person on the payroll (cook, guard, cleaner, warden...). Most of them never log in to the app,
// so this is separate from User/StaffAssignment. `user` can link an employee to an app account.
const employeeSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    phone: { type: String, trim: true, default: null },
    designation: { type: String, required: true, trim: true, maxlength: 60 },

    // MONTHLY: `salary` is the monthly amount. DAILY: `salary` is the rate per day worked.
    payType: { type: String, enum: ['MONTHLY', 'DAILY'], default: 'MONTHLY' },
    // null: the salary is not confirmed yet, so none is worked out.
    salary: { type: Number, default: null, min: 0 },

    // 0 = Sunday ... 6 = Saturday, null = no fixed weekly off.
    weeklyOff: { type: Number, min: 0, max: 6, default: null },

    // Personal details, shown only to people who may also change them.
    address: { type: String, trim: true, maxlength: 300, default: null },
    dateOfBirth: { type: String, default: null }, // YYYY-MM-DD
    emergencyName: { type: String, trim: true, maxlength: 100, default: null },
    emergencyPhone: { type: String, trim: true, maxlength: 20, default: null },
    idType: { type: String, enum: ['AADHAAR', 'PAN', 'DRIVING_LICENCE', 'PASSPORT', 'VOTER_ID', 'OTHER', null], default: null },
    idLast4: { type: String, maxlength: 4, default: null },
    notes: { type: String, trim: true, maxlength: 500, default: null },

    // Private files, never sent with the record. See services/employeePapersService.js.
    photo: { type: privatePhoto, default: undefined, select: false },
    hasPhoto: { type: Boolean, default: false },
    documents: {
      type: [{ kind: { type: String, enum: ['AADHAAR_FRONT', 'AADHAAR_BACK', 'PAN', 'POLICE', 'OTHER'], required: true }, label: { type: String, trim: true, maxlength: 60, default: null }, file: { type: privatePhoto, required: true } }],
      select: false, default: undefined,
    },

    joinDate: { type: String, required: true }, // YYYY-MM-DD
    leftDate: { type: String, default: null },
    // Salary not yet paid on the day they left. See services/salaryDueService.js.
    salaryDue: { type: Number, default: null, min: 0 },
    salaryDueSetAt: { type: Date, default: null },
    status: { type: String, enum: ['ACTIVE', 'LEFT'], default: 'ACTIVE', index: true },
  },
  { timestamps: true }
)

// One record per manager, however many properties they look after.
employeeSchema.index({ organization: 1, user: 1 }, { unique: true, partialFilterExpression: { user: { $type: 'objectId' } } })

export default mongoose.model('Employee', employeeSchema)
