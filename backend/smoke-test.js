// CI smoke verification
const fs=require('fs'); const path=require('path'); const base=__dirname; const read=n=>fs.readFileSync(path.join(base,n),'utf8');
const server=read('server.js'); const workflow=read('verification-workflow.js'); const front=fs.readFileSync(path.join(base,'..','frontend','index.html'),'utf8');
const required=[
 ['verification workflow module',workflow.includes('buildVerificationCase')&&workflow.includes('buildWorkspace')],
 ['verification lifecycle',workflow.includes('OPEN')&&workflow.includes('IN_REVIEW')&&workflow.includes('VERIFIED')&&workflow.includes('CONFLICT')],
 ['verification result states',workflow.includes('PARTIALLY_VERIFIED')&&workflow.includes('UNVERIFIED')],
 ['source linked cases',workflow.includes('sourceReference')&&workflow.includes('evidenceIds')],
 ['verification events',workflow.includes('VERIFICATION_RESULT_RECORDED')&&server.includes('CASE_REVIEW_STARTED')&&workflow.includes('CASE_CREATED')],
 ['reassessment flag',workflow.includes('reassessmentRequired')],
 ['no evidence rule',workflow.includes('NO EVIDENCE ≠ NEGATIVE EVIDENCE')],
 ['workflow imported',server.includes("require('./verification-workflow')")],
 ['workflow health module',server.includes('verification_case_workspace')],
 ['workspace endpoint',server.includes('/api/properties/:id/verification-workspace')],
 ['case create endpoint',server.includes('/api/properties/:id/verification-cases')],
 ['case start endpoint',server.includes('/verification-cases/:caseId/start')],
 ['case result endpoint',server.includes('/verification-cases/:caseId/result')],
 ['case detail endpoint',server.includes('/verification-cases/:caseId')],
 ['case persistence',server.includes('verification_cases.json')&&server.includes("ensureDataFile('verification_cases')")],
 ['report workspace',server.includes('verificationWorkspace')],
 ['audit case creation',server.includes('VERIFICATION_CASE_CREATED')],
 ['audit verification result',server.includes('VERIFICATION_RESULT_RECORDED')],
 ['frontend workspace panel',front.includes('Human Review Workspace')&&front.includes('Verification Workflow')],
 ['frontend workspace loader',front.includes('loadVerificationWorkspace()')&&front.includes('/verification-workspace')]
,
['buyer data layer',server.includes("buyers.json")&&server.includes("ensureDataFile('buyers')")],
['natural language discovery parser',server.includes('parseBuyerQuery')&&server.includes('/api/buyers/query')],
['discovery endpoint',server.includes("app.get('/api/discovery'")],
['matching explain endpoint',server.includes("app.post('/api/matching/explain'")],
['compare endpoint',server.includes("app.post('/api/compare'")],
['buyer activity routes',server.includes("/api/buyers/:buyerId/activity")&&server.includes('BUYER_ACTIVITY_RECORDED')],
['discovery sorting',server.includes('sortDiscovery')&&server.includes("price_asc")&&server.includes("evidence")],
['buyerId discovery',server.includes('req.query.buyerId')&&server.includes('Buyer not found')],
['frontend discovery UI',front.includes('Find My Properties')&&front.includes('runDiscovery()')],
['frontend compare UI',front.includes('Compare Properties')&&front.includes('updateCompareSelection()')]
,
['source registry runtime readiness',read('source-registry.js').includes('runtimePublicFetch')&&read('source-registry.js').includes('RUNTIME_PUBLIC_FETCH_READY')],
['LGD directory registered as manual source',/\{key:'MP_LGD_DIRECTORY'[\s\S]*?enabled:true,liveApi:false/.test(read('source-registry.js'))],
['LGD source warns against title inference',read('source-registry.js').includes('never as proof of ownership, title, parcel boundary or legal clearance')],
['LGD manual lookup connector',read('source-connectors.js').includes("MP_LGD_DIRECTORY:{mode:'PUBLIC_GOVERNMENT_LOOKUP_MANUAL'")&&read('source-connectors.js').includes('function buildLgdDirectoryLookup')],
['LGD lookup remains manual and non-automated',read('source-connectors.js').includes('apiFetch:false,apiKeyRequired:false')&&read('source-connectors.js').includes('PUBLIC_MANUAL_LOOKUP_AVAILABLE')],
['connector runtime readiness',read('source-connectors.js').includes('runtimePublicFetch')&&read('source-connectors.js').includes('RUNTIME_PUBLIC_FETCH_READY')],
['ABPAS runtime fetch',read('source-connectors.js').includes('fetchAbpasLayoutRuntime')&&read('source-connectors.js').includes('PUBLIC_HTML_RUNTIME_FETCH')],
['runtime ingest endpoint',server.includes('/source-check/:key/ingest')&&server.includes('SOURCE_EVIDENCE_INGESTED')]

,['public buyer intake endpoint',server.includes("app.post('/api/public/buyer-leads'")]
,['buyer lead validation and consent',server.includes("b.consent!==true")&&server.includes("Please enter a valid 10-digit Indian mobile number")]
,['buyer lead CRM persistence',server.includes("lead_submissions.json")&&server.includes("QUALIFIED_BUYER_LEAD_RECEIVED")]
,['token-protected lead inbox',server.includes("app.get('/api/lead-inbox'")&&server.includes("leadAdminAuthorized")]
,['lead status lifecycle',server.includes("VISIT_SCHEDULED")&&server.includes("CLOSED_WON")&&server.includes("LEAD_STATUS_UPDATED")]
,['WhatsApp Cloud API template sender',server.includes("notifyLeadOnWhatsApp")&&server.includes("messaging_product:'whatsapp'")&&server.includes("WHATSAPP_TEMPLATE_NAME")]
,['WhatsApp configuration status endpoint',server.includes("app.get('/api/lead-capture/status'")]
,['public intake page and consent checkbox',fs.readFileSync(path.join(base,'..','frontend','buyer-intake.html'),'utf8').includes('name="consent"')&&fs.readFileSync(path.join(base,'..','frontend','buyer-intake.html'),'utf8').includes('/api/public/buyer-leads')]
,['admin inbox token is not persisted',fs.readFileSync(path.join(base,'..','frontend','lead-inbox.html'),'utf8').includes("Authorization':'Bearer '+token.value")&&!fs.readFileSync(path.join(base,'..','frontend','lead-inbox.html'),'utf8').includes('localStorage')]
,['dashboard links to lead tools',front.includes('/buyer-intake.html')&&front.includes('/lead-inbox.html')]

,['CRM contacts require admin authorization',server.includes("app.get('/api/crm/users', (req,res) => { if(!leadAdminAuthorized(req))")]
,['buyer profile listing requires admin authorization',server.includes("app.get('/api/buyers', (req,res) => { if(!leadAdminAuthorized(req))")]
,['buyer activity requires admin authorization',server.includes("app.get('/api/buyers/:buyerId/activity', (req,res) => { if(!leadAdminAuthorized(req))")]
,['consultation listing requires admin authorization',server.includes("app.get('/api/consultations', (req,res) => { if(!leadAdminAuthorized(req))")]
,['buyer profile does not duplicate contact PII',!server.includes("buyer.contact=phone; buyer.email=email")]
]; let pass=0; for(const [n,ok] of required){console.log(`${ok?'PASS':'FAIL'}: ${n}`); if(ok)pass++;} console.log(`PropVeda v1.4.1 static smoke test: ${pass}/${required.length} PASS`); if(pass!==required.length)process.exit(1);


// LGD manual lookup behavior verification
const {buildLgdDirectoryLookup,connectorStatus}=require('./source-connectors');
const lgdLookup=buildLgdDirectoryLookup({district:'Jabalpur',tehsil:'Shahpura'});
const lgdConnector=connectorStatus().find(x=>x.key==='MP_LGD_DIRECTORY');
const lgdChecks=[
 ['LGD lookup builder output',lgdLookup.ready&&lgdLookup.lookup.district==='Jabalpur'&&lgdLookup.lookup.tehsil==='Shahpura'],
 ['LGD connector appears in connector status',Boolean(lgdConnector)],
 ['LGD connector is manual, not automated',lgdConnector?.status==='PUBLIC_MANUAL_LOOKUP_AVAILABLE'&&!lgdConnector?.automatedFetch]
];
let lgdPass=0;for(const [n,ok] of lgdChecks){console.log(`${ok?'PASS':'FAIL'}: ${n}`);if(ok)lgdPass++;}
console.log(`LGD manual lookup behavior: ${lgdPass}/${lgdChecks.length} PASS`);
if(lgdPass!==lgdChecks.length)process.exit(1);

// ABPAS runtime evidence ingest verification

// Property API public-ID regression assertions
const propertyApiChecks=[
 ['evidence list uses canonical property ID',server.includes("filter(e=>e.propertyId===p.id)")],
 ['property intelligence resolves ID before lookup',server.includes("propertyIntelligence(p.id)")],
 ['decision intelligence resolves ID before lookup',server.includes("buildDecisionIntelligence(p.id)")],
 ['evidence intelligence uses canonical ID',server.includes("evidenceIntelligence(p.id)")],
 ['evidence conflicts use canonical ID',server.includes("crossCheckEvidence(p.id)")],
 ['evidence creation stores canonical ID',server.includes("propertyId: p.id, dimension: String(b.dimension)")],
 ['verification filters canonical evidence records',server.includes("matches = rows.filter(e => e.propertyId === p.id)")],
 ['assessment resolves ID before lookup',server.includes("res.json(assessment(p.id))")],
 ['documents list resolves property ID',server.includes("filter(d=>d.propertyId===p.id)")],
 ['GIS list resolves property ID',server.includes("filter(g=>g.propertyId===p.id)")],
 ['report read resolves ID before generation',server.includes("const r=report(p.id)")],
 ['snapshot detail resolves public property ID',server.includes("propertyId===p.id&&x.snapshotId===req.params.snapshotId")],
 ['snapshot compare resolves public property ID',server.includes("app.get('/api/properties/:id/snapshots/compare'")&&server.includes("const rows=read('snapshots').filter(x=>x.propertyId===p.id)")],
 ['report save resolves public property ID',server.includes("app.post('/api/properties/:id/report/save'")&&server.includes("const r=report(p.id)")],
 ['audit read resolves public property ID',server.includes("a.entityId===p.id || a.details?.propertyId===p.id")]
];
let propertyApiPass=0;for(const [n,ok] of propertyApiChecks){console.log(`${ok?'PASS':'FAIL'}: ${n}`);if(ok)propertyApiPass++;}
console.log(`Property API reference checks: ${propertyApiPass}/${propertyApiChecks.length} PASS`);
if(propertyApiPass!==propertyApiChecks.length)process.exit(1);

const remainingAliasChecks=[
 ['document creation resolves public property ID',server.includes("app.post('/api/properties/:id/documents'")&&server.includes("const p=findPropertyByReference(req.params.id)")],
 ['GIS creation resolves public property ID',server.includes("app.post('/api/properties/:id/gis'")&&server.includes("const p=findPropertyByReference(req.params.id)")],
 ['GIS distance resolves public property ID',server.includes("app.post('/api/properties/:id/gis/distance'")&&server.includes("const p=findPropertyByReference(req.params.id)")]
];
let remainingAliasPass=0;for(const [n,ok] of remainingAliasChecks){console.log(`${ok?'PASS':'FAIL'}: ${n}`);if(ok)remainingAliasPass++;}
console.log(`Remaining public-reference checks: ${remainingAliasPass}/${remainingAliasChecks.length} PASS`);
if(remainingAliasPass!==remainingAliasChecks.length)process.exit(1);

// Enforce one canonical resolver across every property-scoped API route.
const propertyRouteLines=server.split('\n').map((line,index)=>({line,index})).filter(x=>x.line.includes('app.')&&x.line.includes('/api/properties/:id'));
const propertyRouteFailures=propertyRouteLines.filter(x=>!server.split('\n').slice(x.index,x.index+10).join('\n').includes('findPropertyByReference(req.params.id)'));
console.log('Property-scoped route resolver coverage: '+(propertyRouteLines.length-propertyRouteFailures.length)+'/'+propertyRouteLines.length+' PASS');
if(propertyRouteFailures.length){console.error(propertyRouteFailures.map(x=>x.line));process.exit(1);}
