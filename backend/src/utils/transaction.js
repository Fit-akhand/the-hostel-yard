import mongoose from 'mongoose'

// Everything in `work` is saved together or not at all. MongoDB runs it again, from the start, if someone else
// changed the same records meanwhile: read inside it whatever it changes, and keep messages out of it.
export const inTransaction = async (work) => {
  const session = await mongoose.startSession()
  try {
    return await session.withTransaction(() => work(session))
  } finally {
    await session.endSession()
  }
}
