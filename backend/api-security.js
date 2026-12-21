const PRIVATE_READ_PATHS = [
  /^\/api\/portfolio\/(?:intelligence|compare)$/,
  /^\/api\/buyers\/[^/]+$/,
  /^\/api\/buyers\/[^/]+\/matches$/,
  /^\/api\/crm\/users\/[^/]+\/interests$/,
  /^\/api\/reports\/[^/]+$/,
  /^\/api\/properties\/[^/]+\/audit$/,
  /^\/api\/automation\/queue$/,
  /^\/api\/buyers\/[^/]+\/activity$/,
  /^\/api\/crm\/users$/,
  /^\/api\/consultations$/,
  /^\/api\/lead-inbox\/[^/]+\/site-visits$/,
  /^\/api\/crm\/events$/,
  /^\/api\/properties\/[^/]+\/(?:audit|timeline|evidence-graph|scenario-intelligence|intelligence|decision-intelligence|transaction-readiness|assessment|documents|gis|report|evidence-watchtower|decision-reassessment|action-orchestration|verification-workspace|verification-cases(?:\/[^/]+(?:\/start|\/result)?)?|provenance|snapshots(?:\/compare|\/[^/]+)?|evidence(?:\/intelligence|\/conflicts)?)$/,
  /^\/api\/properties\/[^/]+\/manage$/,
  /^\/api\/properties\/[^/]+\/source-check\/[^/]+$/,
  /^\/api\/properties\/[^/]+$/,
  /^\/api\/buyers\/[^/]+\/matches$/
];

function createApiSecurityGuard({ isAuthorized, publicWritePaths = ['/api/public/buyer-leads'], privateReadPaths = PRIVATE_READ_PATHS }) {
  const publicPaths = new Set(publicWritePaths.map(path => String(path).toLowerCase()));
  return function apiSecurityGuard(req, res, next) {
    const requestPath = String(req.path || '');
    if (!/^\/api\//i.test(requestPath)) return next();
    const normalizedPath = requestPath.replace(/\/+$/, '').toLowerCase();
    const method = String(req.method || '').toUpperCase();
    const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    const isPrivateRead = ['GET', 'HEAD'].includes(method) && (privateReadPaths.some(pattern => pattern.test(normalizedPath)) || (normalizedPath === '/api/discovery' && Boolean(req.query?.buyerId)));
    if (isWrite && publicPaths.has(normalizedPath)) return next();
    if (!isWrite && !isPrivateRead) return next();
    if (isAuthorized(req)) return next();
    const configured = Boolean(String(process.env.LEAD_ADMIN_TOKEN || '').trim());
    return res.status(configured ? 401 : 503).json({
      error: configured ? 'Admin authorization required.' : 'Protected API access is disabled until LEAD_ADMIN_TOKEN is configured.'
    });
  };
}

module.exports = { createApiSecurityGuard, PRIVATE_READ_PATHS };
