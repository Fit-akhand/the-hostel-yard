import { logServerError } from '../utils/errorLog.js'

export const notFoundHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Resource not found.',
  })
}

export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    return next(err)
  }

  if (err.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: 'Invalid resource ID.',
    })
  }

  const statusCode = err.statusCode || 500
  const isProduction = process.env.NODE_ENV === 'production'

  // Every failure of ours is written down with a short code, which is also shown to the person. 502 and 503
  // carry their own explanation (a payment or ID provider that did not answer).
  const code = statusCode >= 500 ? logServerError(err, req) : null
  if (!isProduction && statusCode === 500) {
    console.error(err)
  }

  const message =
    statusCode === 500 && isProduction
      ? `Something went wrong on our side. Please try again. If it keeps happening, tell the office this code: ${code}`
      : err.message || 'Internal server error.'

  res.status(statusCode).json({
    success: false,
    message,
    ...(code ? { code } : {}),
  })
}
