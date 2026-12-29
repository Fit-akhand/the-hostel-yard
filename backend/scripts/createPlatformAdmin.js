// Creates (or gives a new password to) the platform admin (above the owner) of one business.
//
//   PLATFORM_ADMIN_MONGODB_URI="<database>" node scripts/createPlatformAdmin.js \
//     --owner <owner e-mail> --email <admin e-mail> --phone <10 digit number> --name "<name>"
//
// The database must be named on the command line, so it can never run against the one in .env by mistake.
// The password is typed when asked and is not shown or stored anywhere in readable form.
import readline from 'node:readline'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import Organization from '../src/models/Organization.js'
import User from '../src/models/User.js'

const fail = (message) => { console.error(message); process.exit(1) }
const option = (name) => { const at = process.argv.indexOf(`--${name}`); return at > -1 ? process.argv[at + 1] : null }

// One reader for both questions. Nothing typed is shown.
const reader = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) })
let hidden = false
reader._writeToOutput = (text) => { if (!hidden) process.stdout.write(text) }
const lines = reader[Symbol.asyncIterator]()
const ask = async (question) => {
  process.stdout.write(question)
  hidden = true
  const { value } = await lines.next()
  hidden = false
  process.stdout.write('\n')
  return value || ''
}

const uri = process.env.PLATFORM_ADMIN_MONGODB_URI
if (!uri) fail('Set PLATFORM_ADMIN_MONGODB_URI to the database to use.')
const [ownerEmail, email, phone, name] = ['owner', 'email', 'phone', 'name'].map(option)
if (!ownerEmail || !email || !/^\d{10}$/.test(phone || '') || !name) fail('Give --owner, --email, --phone (10 digits) and --name.')

const password = await ask('New password for the platform admin (at least 12 characters): ')
if (password.length < 12) fail('Use at least 12 characters.')
if ((await ask('Type it again: ')) !== password) fail('The two passwords are different.')
reader.close()

await mongoose.connect(uri)
try {
  const owner = await User.findOne({ email: ownerEmail.toLowerCase(), role: 'BUSINESS_OWNER' })
  const organization = owner && (await Organization.findById(owner.organization))
  if (!organization) fail('No owner with that e-mail.')
  const existing = await User.findOne({ $or: [{ email: email.toLowerCase() }, { phone }] })
  if (existing && (existing.role !== 'MAINTENANCE' || String(existing.organization) !== String(organization._id))) fail('That e-mail or phone belongs to another account.')
  const account = existing || new User({ organization: organization._id, role: 'PLATFORM_ADMIN', email: email.toLowerCase(), phone })
  Object.assign(account, { name, status: 'ACTIVE', passwordHash: await bcrypt.hash(password, 12), tokenVersion: (account.tokenVersion || 0) + 1, isEmailVerified: true })
  await account.save()
  console.log(`${existing ? 'Updated' : 'Created'} the platform admin for "${organization.name}" in database "${mongoose.connection.name}".`)
  console.log('Only this admin can pause the system or switch features off. The owner cannot see or change it.')
} finally {
  await mongoose.disconnect()
}
