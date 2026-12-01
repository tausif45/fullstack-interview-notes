// Errors we expect and want to show the client (400, 404...).
class AppError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
  }
}

// Express 4 does NOT catch rejected promises from async handlers.
// Without this wrapper, a thrown error inside an async route becomes an
// unhandledRejection and the request hangs forever (or the process crashes).
// Express 5 handles this natively, but most existing projects still run Express 4.
const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { AppError, asyncHandler };
