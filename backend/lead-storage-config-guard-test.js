'use strict';

const assert = require('assert');
const { assertLeadStorageConfig } = require('./lead-storage-config-guard');

assert.strictEqual(assertLeadStorageConfig({ configured: true, partiallyConfigured: false, nodeEnv: 'production' }), true);
assert.strictEqual(assertLeadStorageConfig({ configured: false, partiallyConfigured: false, nodeEnv: 'test' }), true);
assert.strictEqual(assertLeadStorageConfig({ configured: false, partiallyConfigured: false, nodeEnv: 'development' }), true);
assert.throws(
  () => assertLeadStorageConfig({ configured: false, partiallyConfigured: false, nodeEnv: 'production' }),
  /required in production/
);
assert.throws(
  () => assertLeadStorageConfig({ configured: false, partiallyConfigured: false, nodeEnv: 'development', render: 'true' }),
  /required in production/
);
assert.throws(
  () => assertLeadStorageConfig({ configured: false, partiallyConfigured: true, nodeEnv: 'test' }),
  /Set both SUPABASE_URL/
);
console.log('Lead storage config guard tests: PASS');
