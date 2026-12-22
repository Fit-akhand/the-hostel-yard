import mongoose from 'mongoose'
import { connectDB } from '../config/db.js'

// Healthy means the database answers, not only that this server is awake.
export const databaseAnswers = async (waitMs = 5000) => {
  let timer
  const work = connectDB().then(() => mongoose.connection.db.admin().ping())
  // The wait may end first; a late failure is then nobody's to handle.
  work.catch(() => {})
  try {
    await Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), waitMs) })])
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}
