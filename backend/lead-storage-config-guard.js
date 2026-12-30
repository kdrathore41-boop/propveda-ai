'use strict';

function assertLeadStorageConfig({
  configured,
  partiallyConfigured,
  nodeEnv = process.env.NODE_ENV,
  render = process.env.RENDER,
  allowLocalJsonLeadStorage = process.env.ALLOW_LOCAL_JSON_LEAD_STORAGE
} = {}) {
  if (partiallyConfigured) {
    throw new Error('Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
  const environment = String(nodeEnv || '').toLowerCase();
  const isProduction = environment === 'production' || String(render || '').toLowerCase() === 'true';
  const explicitlyAllowedLocal = environment === 'test'
    || (environment === 'development' && String(allowLocalJsonLeadStorage || '').toLowerCase() === 'true');
  if (!configured && (isProduction || !explicitlyAllowedLocal)) {
    throw new Error(isProduction
      ? 'Supabase durable lead storage is required in production; refusing to start with local JSON lead storage.'
      : 'Local JSON lead storage requires NODE_ENV=test or NODE_ENV=development with ALLOW_LOCAL_JSON_LEAD_STORAGE=true.');
  }
  return true;
}

module.exports = { assertLeadStorageConfig };
