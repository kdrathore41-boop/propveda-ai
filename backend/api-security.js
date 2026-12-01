const PRIVATE_READ_PATHS = [
  /^\/api\/buyers\/[^/]+$/,
  /^\/api\/buyers\/[^/]+\/matches$/,
  /^\/api\/crm\/users\/[^/]+\/interests$/,
  /^\/api\/reports\/[^/]+$/,
  /^\/api\/properties\/[^/]+\/audit$/,
  /^\/api\/automation\/queue$/
];

function createApiSecurityGuard({ isAuthorized, publicWritePaths = ['/api/public/buyer-leads'], privateReadPaths = PRIVATE_READ_PATHS }) {
  const publicPaths = new Set(publicWritePaths);
  return function apiSecurityGuard(req, res, next) {
    const method = String(req.method || '').toUpperCase();
    const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    const isPrivateRead = method === 'GET' && (privateReadPaths.some(pattern => pattern.test(req.path)) || (req.path === '/api/discovery' && Boolean(req.query?.buyerId)));
    if (isWrite && publicPaths.has(req.path)) return next();
    if (!isWrite && !isPrivateRead) return next();
    if (isAuthorized(req)) return next();
    const configured = Boolean(String(process.env.LEAD_ADMIN_TOKEN || '').trim());
    return res.status(configured ? 401 : 503).json({
      error: configured ? 'Admin authorization required.' : 'Protected API access is disabled until LEAD_ADMIN_TOKEN is configured.'
    });
  };
}

module.exports = { createApiSecurityGuard, PRIVATE_READ_PATHS };
