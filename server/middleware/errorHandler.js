export function errorHandler(err, req, res, _next) {
  if (err?.name === 'ZodError') {
    const first = err.errors?.[0];
    return res.status(400).json({
      error: first ? `${first.path.join('.') || 'field'}: ${first.message}` : 'Invalid input',
      code: 'VALIDATION_ERROR',
      details: err.errors,
    });
  }

  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      error: 'Uploaded CSV exceeds the 10 MB limit.',
      code: 'FILE_TOO_LARGE',
    });
  }

  const status = Number(err?.status || err?.statusCode || 500);
  if (status >= 500) {
    console.error(`[API Error] ${req.method} ${req.originalUrl}:`, err);
  }

  return res.status(status).json({
    error: status >= 500 ? 'Internal server error' : err.message || 'Request failed',
    code: err?.code || 'INTERNAL_ERROR',
  });
}
