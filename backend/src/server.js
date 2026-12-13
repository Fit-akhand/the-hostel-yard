import app from './app.js'
import { connectDB } from './config/db.js'
import { env } from './config/env.js'
import { startLocalScheduler } from './jobs/dailyJobs.js'

const startServer = async () => {
  // On Vercel the function must be listening within moments of starting, or the first request fails. So there
  // it listens first and connects alongside; database calls made meanwhile wait for the connection.
  if (process.env.VERCEL) {
    connectDB().catch((error) => console.error('MongoDB connection failed, will retry on the next call:', error.message))
  } else {
    await connectDB()
  }

  if (process.env.ENABLE_LOCAL_SCHEDULER === 'true') startLocalScheduler()

  // Express passes a start-up failure (such as a busy port) to this callback.
  app.listen(env.port, (error) => {
    if (error) {
      console.error(error.code === 'EADDRINUSE'
        ? `Port ${env.port} is already in use. Stop the other server or set a different PORT.`
        : `The server could not start: ${error.message}`)
      process.exit(1)
    }
    console.log(
      `The Hostel Yard API running on port ${env.port}`
    )
  })
}

startServer().catch((error) => {
  console.error(error.message)
  process.exit(1)
})

// Hosts that run the app as a function (Vercel) look for the app as the default export.
export default app
