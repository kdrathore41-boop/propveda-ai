const assert = require('assert');
const { createApiSecurityGuard } = require('./api-security');
function run(method, path, authorized, query = {}) {
  let nextCalled = false; let statusCode = null; let payload = null;
  const middleware = createApiSecurityGuard({ isAuthorized: () => authorized });
  middleware({ method, path, query }, { status(code) { statusCode = code; return this; }, json(body) { payload = body; return this; } }, () => { nextCalled = true; });
  return { nextCalled, statusCode, payload };
}
const cases = [
 ['public property GET',run('GET','/api/properties',false).nextCalled],
 ['CORS preflight',run('OPTIONS','/api/properties',false).nextCalled],
 ['public buyer intake exception',run('POST','/api/public/buyer-leads',false).nextCalled],
 ['unauthorized property mutation blocked',!run('POST','/api/properties',false).nextCalled],
 ['unauthorized lead status mutation blocked',!run('PATCH','/api/lead-inbox/id',false).nextCalled],
 ['unauthorized delete blocked',!run('DELETE','/api/evidence/id',false).nextCalled],
 ['authorized mutation allowed',run('POST','/api/properties',true).nextCalled],
 ['buyer PII read blocked',!run('GET','/api/buyers/buyer_1',false).nextCalled],
 ['buyer matches read blocked',!run('GET','/api/buyers/buyer_1/matches',false).nextCalled],
 ['CRM interests read blocked',!run('GET','/api/crm/users/user_1/interests',false).nextCalled],
 ['report read blocked',!run('GET','/api/reports/report_1',false).nextCalled],
 ['property audit read blocked',!run('GET','/api/properties/property_1/audit',false).nextCalled],
 ['buyer-specific discovery blocked',!run('GET','/api/discovery',false,{buyerId:'buyer_1'}).nextCalled],
 ['public discovery without buyer ID allowed',run('GET','/api/discovery',false,{}).nextCalled],
 ['automation queue read blocked',!run('GET','/api/automation/queue',false).nextCalled],
 ['authorized private read allowed',run('GET','/api/reports/report_1',true).nextCalled]
];
for (const [name, ok] of cases) { console.log((ok?'PASS: ':'FAIL: ')+name); assert.ok(ok,name); }
console.log('API security guard tests: 16/16 PASS');
