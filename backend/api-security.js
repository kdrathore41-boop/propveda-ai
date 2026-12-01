function createApiWriteGuard({ isAuthorized, publicWritePaths = ['/api/public/buyer-leads'] }) {
  const publicPaths = new Set(publicWritePaths);
  return function apiWriteGuard(req, res, next) {
    const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(req.method || '').toUpperCase());
    if (!isWrite || publicPaths.has(req.path)) return next();
    if (isAuthorized(req)) return next();
    const configured = Boolean(String(process.env.LEAD_ADMIN_TOKEN || '').trim());
    return res.status(configured ? 401 : 503).json({
      error: configured ? 'Admin authorization required.' : 'Protected API writes are disabled until LEAD_ADMIN_TOKEN is configured.'
    });
  };
}

module.exports = { createApiWriteGuard };
