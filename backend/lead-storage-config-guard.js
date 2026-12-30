'use strict';

function assertLeadStorageConfig({
  configured,
  partiallyConfigured,
  nodeEnv = process.env.NODE_ENV,
  render = process.env.RENDER
} = {}) {
  if (partiallyConfigured) {
    throw new Error('Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
  const isProduction = String(nodeEnv || '').toLowerCase() === 'production'
    || String(render || '').toLowerCase() === 'true';
  if (!configured && isProduction) {
    throw new Error('Supabase durable lead storage is required in production; refusing to start with local JSON lead storage.');
  }
  return true;
}

module.exports = { assertLeadStorageConfig };
