class AppError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

module.exports = {
  AppError,
  badRequest: (m, code, d) => new AppError(400, m, code || 'BAD_REQUEST', d),
  unauthorized: (m = 'Please sign in to continue', code) => new AppError(401, m, code || 'UNAUTHORIZED'),
  forbidden: (m = 'You do not have permission to do this', code) => new AppError(403, m, code || 'FORBIDDEN'),
  notFound: (what = 'Record') => new AppError(404, `${what} not found`, 'NOT_FOUND'),
  conflict: (m, code, d) => new AppError(409, m, code || 'CONFLICT', d),
};
