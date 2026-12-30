const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createApiSecurityGuard } = require('./api-security');
function run(method, path, authorized, query = {}) {
  let nextCalled = false; let statusCode = null; let payload = null;
  const middleware = createApiSecurityGuard({ isAuthorized: () => authorized });
  middleware({ method, path, query }, { status(code) { statusCode = code; return this; }, json(body) { payload = body; return this; } }, () => { nextCalled = true; });
  return { nextCalled, statusCode, payload };
}
const cases = [
 ['unauthorized property management detail read blocked',!run('GET','/api/properties/p1/manage',false).nextCalled],
 ['Narmada X review status read protected',!run('GET','/api/narmada-x/review/status',false).nextCalled],
 ['Narmada X review resolve write protected',!run('POST','/api/narmada-x/review/village-identity/resolve',false).nextCalled],
 ['authorized Narmada X review write allowed',run('POST','/api/narmada-x/review/village-identity/resolve',true).nextCalled],
 ['authorized property management detail read allowed',run('GET','/api/properties/p1/manage',true).nextCalled],
 ['public property GET',run('GET','/api/properties',false).nextCalled],
 ['safe public property detail remains readable',run('GET','/api/properties/p1',false).nextCalled],
 ['CORS preflight',run('OPTIONS','/api/properties',false).nextCalled],
 ['public buyer intake exception',run('POST','/api/public/buyer-leads',false).nextCalled],
 ['unauthorized property mutation blocked',!run('POST','/api/properties',false).nextCalled],
 ['unauthorized lead status mutation blocked',!run('PATCH','/api/lead-inbox/id',false).nextCalled],
 ['unauthorized site visit creation blocked',!run('POST','/api/lead-inbox/lead_1/site-visits',false).nextCalled],
 ['unauthorized site visit update blocked',!run('PATCH','/api/site-visits/visit_1',false).nextCalled],
 ['unauthorized site visit history read blocked',!run('GET','/api/lead-inbox/lead_1/site-visits',false).nextCalled],
 ['authorized site visit history read allowed',run('GET','/api/lead-inbox/lead_1/site-visits',true).nextCalled],
 ['unauthorized delete blocked',!run('DELETE','/api/evidence/id',false).nextCalled],
 ['authorized mutation allowed',run('POST','/api/properties',true).nextCalled],
 ...['POST','PUT','PATCH','DELETE'].map(method => [
   'unauthorized '+method+' to an unlisted API path is blocked',
   !run(method,'/api/security-test-write',false).nextCalled
 ]),
 ...['POST','PUT','PATCH','DELETE'].map(method => [
   'authorized '+method+' to an unlisted API path is allowed',
   run(method,'/api/security-test-write',true).nextCalled
 ]),
 ['public buyer intake exception is exact-path only',!run('POST','/api/public/buyer-leads/extra',false).nextCalled],
 ['normalized public buyer intake path remains the only write exception',run('POST','/API/public/buyer-leads/',false).nextCalled],
 ['buyer PII read blocked',!run('GET','/api/buyers/buyer_1',false).nextCalled],
 ['buyer matches read blocked',!run('GET','/api/buyers/buyer_1/matches',false).nextCalled],
 ['CRM interests read blocked',!run('GET','/api/crm/users/user_1/interests',false).nextCalled],
 ['report read blocked',!run('GET','/api/reports/report_1',false).nextCalled],
 ['property audit read blocked',!run('GET','/api/properties/property_1/audit',false).nextCalled],
 ['buyer-specific discovery blocked',!run('GET','/api/discovery',false,{buyerId:'buyer_1'}).nextCalled],
 ['public discovery without buyer ID allowed',run('GET','/api/discovery',false,{}).nextCalled],
 ['automation queue read blocked',!run('GET','/api/automation/queue',false).nextCalled],
 ['buyer activity read blocked',!run('GET','/api/buyers/buyer_1/activity',false).nextCalled],
 ['CRM contacts read blocked',!run('GET','/api/crm/users',false).nextCalled],
 ['consultations read blocked',!run('GET','/api/consultations',false).nextCalled],
 ['CRM events read blocked',!run('GET','/api/crm/events',false).nextCalled],
 ['property evidence read blocked',!run('GET','/api/properties/p1/evidence',false).nextCalled],
 ['property documents read blocked',!run('GET','/api/properties/p1/documents',false).nextCalled],
 ['property GIS read blocked',!run('GET','/api/properties/p1/gis',false).nextCalled],
 ['property report read blocked',!run('GET','/api/properties/p1/report',false).nextCalled],
 ['verification workspace read blocked',!run('GET','/api/properties/p1/verification-workspace',false).nextCalled],
 ['snapshot compare read blocked',!run('GET','/api/properties/p1/snapshots/compare',false).nextCalled],
 ['source check execution read blocked',!run('GET','/api/properties/p1/source-check/MP_BHULEKH',false).nextCalled],
 ['public scheme graph remains readable',run('GET','/api/schemes/jda-scheme-6-sanjeevni-nagar/evidence-graph',false).nextCalled],
 ['property evidence graph read blocked',!run('GET','/api/properties/p1/evidence-graph',false).nextCalled],
 ['scenario intelligence read blocked',!run('GET','/api/properties/p1/scenario-intelligence',false).nextCalled],
 ['property intelligence read blocked',!run('GET','/api/properties/p1/intelligence',false).nextCalled],
 ['decision intelligence read blocked',!run('GET','/api/properties/p1/decision-intelligence',false).nextCalled],
 ['transaction readiness read blocked',!run('GET','/api/properties/p1/transaction-readiness',false).nextCalled],
 ['portfolio intelligence read blocked',!run('GET','/api/portfolio/intelligence',false).nextCalled],
 ['portfolio compare read blocked',!run('GET','/api/portfolio/compare',false).nextCalled],
 ['authorized private read allowed',run('GET','/api/reports/report_1',true).nextCalled]
];
cases.push(
  ['property timeline read blocked',!run('GET','/api/properties/p1/timeline',false).nextCalled],
  ['evidence watchtower read blocked',!run('GET','/api/properties/p1/evidence-watchtower',false).nextCalled],
  ['decision reassessment read blocked',!run('GET','/api/properties/p1/decision-reassessment',false).nextCalled],
  ['action orchestration read blocked',!run('GET','/api/properties/p1/action-orchestration',false).nextCalled],
  ['verification case detail read blocked',!run('GET','/api/properties/p1/verification-cases/case_1',false).nextCalled],
  ['provenance read blocked',!run('GET','/api/properties/p1/provenance',false).nextCalled],
  ['snapshot collection read blocked',!run('GET','/api/properties/p1/snapshots',false).nextCalled],
  ['evidence intelligence read blocked',!run('GET','/api/properties/p1/evidence/intelligence',false).nextCalled],
  ['evidence conflicts read blocked',!run('GET','/api/properties/p1/evidence/conflicts',false).nextCalled],
  ['source check read blocked',!run('GET','/api/properties/p1/source-check/MP_BHULEKH',false).nextCalled]
);
const priorAdminToken = process.env.LEAD_ADMIN_TOKEN;
delete process.env.LEAD_ADMIN_TOKEN;
const missingAdminToken = run('GET','/api/reports/report_1',false);
const missingAdminWriteToken = run('POST','/api/properties',false);
process.env.LEAD_ADMIN_TOKEN = 'configured-test-secret';
const invalidAdminToken = run('GET','/api/reports/report_1',false);
const invalidAdminWriteToken = run('DELETE','/api/properties/p1',false);
if (priorAdminToken === undefined) delete process.env.LEAD_ADMIN_TOKEN;
else process.env.LEAD_ADMIN_TOKEN = priorAdminToken;
cases.push(
  ['non-API requests bypass API security guard',run('POST','/contact',false).nextCalled],
  ['missing admin token fails closed with 503',missingAdminToken.statusCode===503],
  ['missing admin token blocks API writes with 503',missingAdminWriteToken.statusCode===503],
  ['invalid admin token rejected with 401',invalidAdminToken.statusCode===401],
  ['invalid admin token blocks API writes with 401',invalidAdminWriteToken.statusCode===401]
);
const serverSource = fs.readFileSync(path.join(__dirname,'server.js'),'utf8');
cases.push(['API security guard mounted at root to preserve full request path',
  serverSource.includes('app.use(createApiSecurityGuard({ isAuthorized: leadAdminAuthorized }));') &&
  !serverSource.includes("app.use('/api', createApiSecurityGuard")]);
cases.push(['lead rate limiter uses trusted proxy IP, not spoofable raw header',
  serverSource.includes("app.set('trust proxy', 1);") &&
  serverSource.includes("const ip=String(req.ip||req.socket.remoteAddress||'unknown').slice(0,120);") &&
  !serverSource.includes("req.headers['x-forwarded-for']")]);
cases.push(['admin token comparison checks UTF-8 byte lengths before timing-safe comparison',
  serverSource.includes("const expected = Buffer.from(expectedValue, 'utf8');") &&
  serverSource.includes("const supplied = Buffer.from(suppliedValue, 'utf8');") &&
  serverSource.includes('supplied.length === expected.length') &&
  serverSource.includes('timingSafeEqual(supplied, expected)')]);
cases.push(
  ['uppercase API path cannot bypass private-read protection',!run('GET','/API/properties/p1/evidence',false).nextCalled],
  ['trailing slash cannot bypass private-read protection',!run('GET','/api/properties/p1/evidence/',false).nextCalled],
  ['normalized public buyer intake remains available',run('POST','/API/public/buyer-leads/',false).nextCalled],
  ['uppercase buyer-specific discovery remains protected',!run('GET','/API/discovery',false,{buyerId:'buyer_1'}).nextCalled]
);
cases.push(
  ['HEAD request to private property evidence is blocked',!run('HEAD','/api/properties/p1/evidence',false).nextCalled],
  ['HEAD request to private portfolio intelligence is blocked',!run('HEAD','/api/portfolio/intelligence',false).nextCalled],
  ['HEAD request to buyer-specific discovery is blocked',!run('HEAD','/api/discovery',false,{buyerId:'buyer_1'}).nextCalled]
);
cases.push(['CORS is disabled by default unless a trusted origin is configured',
  serverSource.includes("const corsOrigin = String(process.env.CORS_ORIGIN || '').trim();") &&
  serverSource.includes(': false };')]);
const projectionStart=serverSource.indexOf('function publicPropertyView(property) {');
const projectionEnd=serverSource.indexOf('\n}',projectionStart);
const projectionSource=projectionStart>=0&&projectionEnd>projectionStart?serverSource.slice(projectionStart,projectionEnd+2):'';
cases.push(
  ['public property projection exists and explicitly selects safe fields',
    projectionSource.includes('id:property.id')&&projectionSource.includes('propertyId:property.propertyId')&&
    projectionSource.includes('name:property.name')&&projectionSource.includes('location:property.location')&&
    projectionSource.includes('district:property.district')&&projectionSource.includes('khasra:property.khasra')&&
    projectionSource.includes('project:property.project')],
  ['public property collection uses safe projection',
    serverSource.includes("app.get('/api/properties', (req, res) => res.json(read('properties').map(publicPropertyView)));")],
  ['public property detail uses safe projection',
    serverSource.includes('res.json(publicPropertyView(row));')],
  ['public projection does not expose coordinates, developer, or creation timestamp',
    !/coordinates:|developer:|createdAt:/.test(projectionSource)]
);
for (const [name, ok] of cases) { console.log((ok?'PASS: ':'FAIL: ')+name); assert.ok(ok,name); }
console.log('API security guard tests: '+cases.length+'/'+cases.length+' PASS');
