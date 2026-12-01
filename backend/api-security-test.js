const assert = require('assert');
const { createApiWriteGuard } = require('./api-security');
function run(method, path, authorized) {
  let nextCalled = false;
  let statusCode = null;
  let payload = null;
  const middleware = createApiWriteGuard({ isAuthorized: () => authorized });
  middleware({ method, path }, { status(code) { statusCode = code; return this; }, json(body) { payload = body; return this; } }, () => { nextCalled = true; });
  return { nextCalled, statusCode, payload };
}
assert.strictEqual(run('GET','/api/properties',false).nextCalled,true);
assert.strictEqual(run('OPTIONS','/api/properties',false).nextCalled,true);
assert.strictEqual(run('POST','/api/public/buyer-leads',false).nextCalled,true);
assert.strictEqual(run('POST','/api/properties',false).nextCalled,false);
assert.strictEqual(run('PATCH','/api/lead-inbox/id',false).nextCalled,false);
assert.strictEqual(run('DELETE','/api/evidence/id',false).nextCalled,false);
assert.strictEqual(run('POST','/api/properties',true).nextCalled,true);
console.log('API security guard tests: 7/7 PASS');
