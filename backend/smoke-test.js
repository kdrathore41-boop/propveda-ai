// CI smoke verification
const fs=require('fs'); const path=require('path'); const base=__dirname; const read=n=>fs.readFileSync(path.join(base,n),'utf8');
const server=read('server.js'); const workflow=read('verification-workflow.js'); const front=fs.readFileSync(path.join(base,'..','frontend','index.html'),'utf8'); const buyerIntake=fs.readFileSync(path.join(base,'..','frontend','buyer-intake.html'),'utf8'); const leadInbox=fs.readFileSync(path.join(base,'..','frontend','lead-inbox.html'),'utf8');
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
 ['JDA scheme evidence graph route uses graph builder',server.includes("app.get('/api/schemes/:schemeId/evidence-graph'")&&server.includes('buildSchemeEvidenceGraph(record)')],
 ['JDA scheme graph route restricts known scheme IDs',server.includes("jda-scheme-6-sanjeevni-nagar")&&server.includes("jda_scheme_6_research")&&server.includes("Scheme research record not found")],
 ['case create endpoint',server.includes('/api/properties/:id/verification-cases')],
 ['case start endpoint',server.includes('/verification-cases/:caseId/start')],
 ['case result endpoint',server.includes('/verification-cases/:caseId/result')],
 ['case detail endpoint',server.includes('/verification-cases/:caseId')],
 ['case persistence',server.includes('verification_cases.json')&&server.includes("ensureDataFile('verification_cases')")],
 ['report workspace',server.includes('verificationWorkspace')],
 ['audit case creation',server.includes('VERIFICATION_CASE_CREATED')],
 ['audit verification result',server.includes('VERIFICATION_RESULT_RECORDED')],
 ['frontend workspace panel',front.includes('Human Review Workspace')&&front.includes('Verification Workflow')],
 ['JDA Scheme 6 dashboard panel',front.includes('JDA Scheme 6 · Sanjeevni Nagar')&&front.includes('schemeGraphSummary')],
 ['dashboard labels overview metrics as current-property-only and separates scheme research',front.includes('केवल चुनी हुई Current Property के आँकड़े हैं')&&front.includes('Scheme-level Research panel')],
 ['JDA Scheme 6 dashboard loads evidence API',front.includes("loadSchemeEvidenceGraph()")&&front.includes("/api/schemes/jda-scheme-6-sanjeevni-nagar/evidence-graph")],
 ['JDA dashboard displays verification limits',front.includes('Individual plot verification')&&front.includes('NO EVIDENCE is not NEGATIVE EVIDENCE.')],
 ['JDA dashboard renders recorded evidence source, status, confidence and notes',front.includes('Recorded evidence')&&front.includes('n.meta?.sourceType')&&front.includes('n.meta?.confidence')&&front.includes('n.meta?.notes')],
 ['JDA dashboard renders source-check outcomes and pending gaps',front.includes('Source checks')&&front.includes('n.meta?.observedResult')&&front.includes('Open verification gaps')],
 ['JDA dashboard escapes evidence and source-check text before HTML rendering',front.includes("esc(n.meta?.notes||'No supporting note recorded.')")&&front.includes("esc(n.meta?.observedResult||'No result recorded')")],
 ['frontend workspace loader',front.includes('loadVerificationWorkspace()')&&front.includes('/verification-workspace')]
,
['buyer data layer',server.includes("buyers.json")&&server.includes("ensureDataFile('buyers')")],
['natural language discovery parser',server.includes('parseBuyerQuery')&&server.includes('/api/buyers/query')],
['property creation trims and validates required identity fields',server.includes("const name=String(body.name||'').trim(), location=String(body.location||'').trim()")&&server.includes("if (!name || !location) return res.status(400)")],['property creation allowlists supported property types',server.includes("new Set(['PLOT','HOUSE','DUPLEX','FARMLAND','FLAT','COMMERCIAL'])")],['property creation rejects invalid negative or non-numeric price and size',server.includes("Number.isFinite(parsed)&&parsed>=0")&&server.includes("label+' must be a non-negative number'")],['property creation rejects invalid coordinates',server.includes("coordinates must contain valid latitude and longitude")],['duplicate identity normalization collapses repeated whitespace',server.includes(String.raw`replace(/\s+/g,' ')`)],['property creation detects duplicate identity records',server.includes("same name, location and khasra already exists")&&server.includes('existingPropertyId')],['property creation stores structured matching fields',server.includes('...(propertyType?{propertyType}:{})')&&server.includes('...(price.value!==null?{price:price.value}:{})')&&server.includes('...(size.value!==null?{size:size.value}:{})')],['property management UI lists records and respects admin lock',front.includes('id="propertyManager"')&&front.includes('renderPropertyManager(ps)')&&front.includes("!adminToken?'disabled':''")],
['property editor fetches protected full details',front.includes("/api/properties/'+encodeURIComponent(id)+'/manage")&&front.includes('async function openPropertyEditor')],
['property editor saves through validated PATCH API',front.includes("method:'PATCH'")&&front.includes('saveManagedProperty(event)')],
['property management displays inventory status and controls',front.includes('togglePropertyStatus')&&front.includes('inventoryStatus||\'ACTIVE\'')],
['public property projection includes only safe inventory status',server.includes('inventoryStatus:property.inventoryStatus||\'ACTIVE\'')],
['protected property management detail endpoint exists',server.includes("app.get('/api/properties/:id/manage'")],
['property evidence entry form is available per property and admin gated',front.includes('openEvidenceEntry')&&front.includes('Add Evidence')&&front.includes('!adminToken?\'disabled\':\'\'')],
['evidence form submits to the property evidence API',front.includes("'/evidence',{method:'POST'")&&front.includes('savePropertyEvidence(event)')],
['evidence form requires observation and traceable source',front.includes('id="evidenceObservation" required')&&front.includes('id="evidenceSource" required')],
['manual evidence form does not offer VERIFIED status',front.includes('id="evidenceStatus"')&&!front.slice(front.indexOf('id="evidenceStatus"'),front.indexOf('</select>',front.indexOf('id="evidenceStatus"'))).includes('value="VERIFIED"')],
['evidence entry warns that recording evidence is not verification',front.includes('इस form में VERIFIED status उपलब्ध नहीं है')&&front.includes('Verification is not implied.')],
['property document intake form is present and admin gated',front.includes('openDocumentEntry')&&front.includes('Add Document')&&front.includes('!adminToken?\'disabled\':\'\'')],
['property document form submits source and reference to documents API',front.includes('savePropertyDocument(event)')&&front.includes("'/documents',{method:'POST'")&&front.includes('reference:val(\'managedDocumentReference\')')],
['document records list is loaded through protected property documents endpoint',front.includes('loadManagedDocuments(id)')&&front.includes("'/documents')")],
['document API requires nonempty trimmed name and text',server.includes("name=String(b.name||'').trim(), documentText=String(b.text||'').trim()")&&server.includes('if(!name||!documentText)')],
['document API enforces text and metadata length limits',server.includes('documentText.length>200000')&&server.includes('reference.length>500')],
['document API rejects unsupported types and fixes review status',server.includes('if(!DOC_TYPES.includes(type))')&&server.includes("status:'REVIEW_REQUIRED'")],
['document API stores source and reference metadata',server.includes('text:documentText,source,reference,clauses:detectClauses(documentText)')],
['document UI explains clause flags are not legal verification',front.includes('automated clause flags are not legal verification')&&front.includes('PDF/file upload is not available')],
['admin property creation form is present and submits to property API',front.includes('id="propertyCreatePanel"')&&front.includes("j('/api/properties',{method:'POST'")&&front.includes('createManagedProperty(event)')],
['property creation form is disabled until admin unlock',front.includes('id="newPropertyButton" disabled')&&front.includes('addButton.disabled=!adminToken')],
['property creation clearly labels records as unverified inventory',front.includes('ACTIVE INVENTORY, never VERIFIED')&&front.includes('title, ownership, approvals')],
['new property API records explicitly default to active inventory',server.includes("inventoryStatus:'ACTIVE', recordType:'INVENTORY'")],
['property creation validates purpose allowlist',server.includes("validPurposes=new Set(['SELF_USE','INVESTMENT','COMMERCIAL','FARMHOUSE','GENERAL'])")&&server.includes("if(purpose&&!validPurposes.has(purpose))")],
['property metadata PATCH route exists',server.includes("app.patch('/api/properties/:id'")],
['property update rejects unknown fields and empty requests',server.includes('Unsupported property fields')&&server.includes('At least one property field is required')],
['property update validates required identity and numeric fields',server.includes("key+' cannot be empty'")&&server.includes("label+' must be a non-negative number'")],
['property update prevents duplicate identity and preserves audit trail',server.includes('i!==index&&norm(p.name)===norm(updated.name)')&&server.includes("audit('PROPERTY_UPDATED'")],
['property update cannot change IDs, demo classification or verification data',server.includes("const allowed=new Set(['name','location','district','tehsil','khasra','project','developer','propertyType','type','price','askingPrice','size','area','purpose','coordinates'])")],
['inventory status API supports only ACTIVE and INACTIVE',server.includes("app.patch('/api/properties/:id/status'")&&server.includes("!['ACTIVE','INACTIVE'].includes(requested)")],
['inactive inventory excluded from discovery and buyer matches',(server.match(/inventoryStatus\|\|'ACTIVE'/g)||[]).length>=2],
['inventory status changes are audited',server.includes("audit('PROPERTY_INVENTORY_STATUS_CHANGED'")],
['demo property identified separately from real inventory',server.includes('function isDemoProperty(property)')&&server.includes("property?.isDemo===true")&&server.includes("property?.recordType==='DEMO'")&&server.includes("idValue==='PROP_DEMO_001'")&&server.includes("reference==='PV-JBP-DEMO-001'")],
['demo records excluded from buyer discovery and saved-buyer matches',(server.match(/filter\(p=>!isDemoProperty\(p\)&&String\(p\.inventoryStatus/g)||[]).length>=2],
['dashboard explicitly labels demo property as not real inventory',front.includes('DEMO · NOT REAL INVENTORY')],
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
['runtime ingest endpoint',server.includes('/source-check/:key/ingest')&&server.includes("operation:'SOURCE_EVIDENCE_INGEST'")&&server.includes('MANUAL_LOOKUP_ONLY')&&server.includes('DATA_RETRIEVED')&&read('source-check-lifecycle.js').includes("operation + '_REQUESTED'")&&read('source-check-lifecycle.js').includes("operation + '_SUCCEEDED'")&&read('source-check-lifecycle.js').includes("operation + '_FAILED'")]

,['public buyer intake endpoint',server.includes("app.post('/api/public/buyer-leads'")]
,['buyer lead validation and consent',server.includes("b.consent!==true")&&server.includes("Please enter a valid 10-digit Indian mobile number")]
,['buyer lead CRM persistence',server.includes("lead_submissions.json")&&server.includes("QUALIFIED_BUYER_LEAD_RECEIVED")]
,['Barela/Katangi project preference is captured by the public form',buyerIntake.includes('id="preferredProject"')&&['BARELA','KATANGI','BOTH','NOT_SURE'].every(v=>buyerIntake.includes('value="'+v+'"'))&&buyerIntake.includes('preferredProject:document.getElementById(\'preferredProject\').value')],
['project preference is validated and saved to each CRM lead',server.includes("const preferredProject=String(b.preferredProject||'NOT_SPECIFIED')")&&server.includes("!['BARELA','KATANGI','BOTH','NOT_SURE','NOT_SPECIFIED'].includes(preferredProject)")&&server.includes('budgetMax,purpose,location,preferredProject,propertyTypes,timeline,siteVisit')],
['admin lead inbox displays the preferred project',leadInbox.includes('<b>Project:</b>')&&leadInbox.includes('x.preferredProject')],
['token-protected lead inbox',server.includes("app.get('/api/lead-inbox'")&&server.includes("leadAdminAuthorized")]
,['lead status lifecycle',server.includes("VISIT_SCHEDULED")&&server.includes("CLOSED_WON")&&server.includes("LEAD_STATUS_UPDATED")]
,['WhatsApp Cloud API template sender',server.includes("notifyLeadOnWhatsApp")&&server.includes("messaging_product:'whatsapp'")&&server.includes("WHATSAPP_TEMPLATE_NAME")]
,['WhatsApp configuration status endpoint',server.includes("app.get('/api/lead-capture/status'")]
,['public intake page and consent checkbox',fs.readFileSync(path.join(base,'..','frontend','buyer-intake.html'),'utf8').includes('name="consent"')&&fs.readFileSync(path.join(base,'..','frontend','buyer-intake.html'),'utf8').includes('/api/public/buyer-leads')]
,['admin inbox token is not persisted',leadInbox.includes("Authorization':'Bearer '+cleanToken")&&!/localStorage|sessionStorage/.test(leadInbox)]
,['dashboard links to lead tools',front.includes('/buyer-intake.html')&&front.includes('/lead-inbox.html')]

,['CRM contacts require admin authorization',server.includes("app.get('/api/crm/users', (req,res) => { if(!leadAdminAuthorized(req))")]
,['buyer profile listing requires admin authorization',server.includes("app.get('/api/buyers', (req,res) => { if(!leadAdminAuthorized(req))")]
,['buyer activity requires admin authorization',server.includes("app.get('/api/buyers/:buyerId/activity', (req,res) => { if(!leadAdminAuthorized(req))")]
,['consultation listing requires admin authorization',server.includes("app.get('/api/consultations', (req,res) => { if(!leadAdminAuthorized(req))")]
,['buyer profile does not duplicate contact PII',!server.includes("buyer.contact=phone; buyer.email=email")]
,['buyer intake offers all six supported property types',['PLOT','HOUSE','DUPLEX','FARMLAND','FLAT','COMMERCIAL'].every(t=>buyerIntake.includes('value="'+t+'"'))]
,['buyer lead API preserves every supported selected property type',server.includes("['PLOT','HOUSE','DUPLEX','FARMLAND','FLAT','COMMERCIAL'].includes(x)")&&!server.includes(".slice(0,4):[]")]
,['buyer lead API removes duplicate property type selections',server.includes("[...new Set(b.propertyTypes.map(x=>String(x).toUpperCase())")],
['natural-language discovery recognizes farmland before generic land/plot',server.includes("out.propertyTypes=['FARMLAND']")&&server.includes('\\bfarmland\\b')&&server.indexOf("out.propertyTypes=['FARMLAND']")<server.indexOf("out.propertyTypes=['PLOT']")],['discovery receives structured buyer priorities',server.includes('priorities:requestedPriorities')&&server.includes('evaluateBuyerPriorities')&&front.includes("params.set('priorities',priorities.join(','))")],['discovery priority checks do not infer missing facts',server.includes("state:available?'MATCH':'NOT_CONFIRMED'")&&server.includes("needs.push('PREFERENCES_CONFIRMATION')")],['discovery preserves LOW/MEDIUM/HIGH budget band',server.includes("budgetBand:['LOW','MEDIUM','HIGH'].includes")&&server.includes('budgetBand,priorities:requestedPriorities')&&front.includes("params.set('budgetBand',s.budget)")],['budget band is not treated as a numeric price limit without configured thresholds',server.includes("state:'NOT_CONFIGURED'")&&server.includes("needs.push('BUDGET_BAND_CONFIRMATION')")&&front.includes('range needs confirmation')&&front.includes('x.needsConfirmation?.length')],['discovery source has no literal escaped newline syntax error',!server.includes(String.raw`\n  if(b.budgetBand`)],['fit score requires every requested criterion to be confirmed for STRONG_FIT',server.includes('matched===required&&pending===0')&&server.includes('requestedCriteria:required')],['fit explanation separates buyer fit from legal/title verification',server.includes('not a property quality, title, safety, legal verification')&&server.includes('Evidence availability does not mean evidence is verified.')]]; let pass=0; for(const [n,ok] of required){console.log(`${ok?'PASS':'FAIL'}: ${n}`); if(ok)pass++;} console.log(`PropVeda v1.4.1 static smoke test: ${pass}/${required.length} PASS`); if(pass!==required.length)process.exit(1);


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


// Decision intelligence evidence-state behavior tests
const {decisionIntelligence}=require('./decision-intelligence');
const testAssessment={decision:'HOLD'};
const sampleEvidence=[
 {id:'ev_title_test',dimension:'TITLE',status:'NOT_CHECKED',confidence:'UNKNOWN'},
 {id:'ev_planning_test',dimension:'PLANNING',status:'NOT_CHECKED',confidence:'UNKNOWN'}
];
const sampleIntel={freshness:[{evidenceId:'ev_title_test',label:'AGING'},{evidenceId:'ev_planning_test',label:'AGING'}],conflicts:{conflictCount:0}};
const sampleDecision=decisionIntelligence('prop_test',{id:'prop_test'},sampleEvidence,testAssessment,sampleIntel);
const titleNeed=sampleDecision.whatNeedsVerification.find(x=>x.dimension==='TITLE');
const titleAction=sampleDecision.prioritizedActions.find(x=>x.dimension==='TITLE');
const partialDecision=decisionIntelligence('prop_test',{id:'prop_test'},[{id:'ev_partial_test',dimension:'TITLE',status:'PARTIALLY_VERIFIED',confidence:'LOW'}],testAssessment,{freshness:[],conflicts:{conflictCount:0}});
const partialAction=partialDecision.prioritizedActions.find(x=>x.dimension==='TITLE');
const emptyDecision=decisionIntelligence('prop_test',{id:'prop_test'},[],testAssessment,{freshness:[],conflicts:{conflictCount:0}});
const emptyTitle=emptyDecision.prioritizedActions.find(x=>x.dimension==='TITLE');
const decisionChecks=[
 ['recorded NOT_CHECKED evidence is not described as absent',titleNeed?.reason==='Evidence is recorded for this dimension but has not been verified.'],
 ['existing evidence IDs are carried into verification actions',titleAction?.type==='VERIFY_EXISTING_EVIDENCE'&&titleAction.evidenceIds.includes('ev_title_test')],
 ['PARTIALLY_VERIFIED evidence remains a required action',partialAction?.type==='COMPLETE_PARTIAL_VERIFICATION'&&partialDecision.whatNeedsVerification.some(x=>x.dimension==='TITLE'&&x.status==='PARTIALLY_VERIFIED')],
 ['dimensions with no evidence request collection',emptyTitle?.type==='COLLECT_EVIDENCE'&&emptyTitle.evidenceIds.length===0],
 ['partial verification takes precedence when unchecked evidence is also present',decisionIntelligence('prop_test',{id:'prop_test'},[{id:'ev_partial_mix',dimension:'TITLE',status:'PARTIALLY_VERIFIED',confidence:'LOW'},{id:'ev_unchecked_mix',dimension:'TITLE',status:'NOT_CHECKED',confidence:'UNKNOWN'}],testAssessment,{freshness:[],conflicts:{conflictCount:0}}).prioritizedActions.find(x=>x.dimension==='TITLE')?.type==='COMPLETE_PARTIAL_VERIFICATION']
];
let decisionPass=0;for(const [n,ok] of decisionChecks){console.log(`${ok?'PASS':'FAIL'}: ${n}`);if(ok)decisionPass++;}
console.log(`Decision intelligence evidence-state tests: ${decisionPass}/${decisionChecks.length} PASS`);
if(decisionPass!==decisionChecks.length)process.exit(1);


// Verification result must update only the evidence linked to its case.
const {applyEvidenceResult}=require('./verification-workflow');
const verificationCase={caseId:'case_test',propertyId:'prop_test',evidenceIds:['ev_linked','ev_conflict']};
const makeEvidenceRows=()=>[
 {id:'ev_linked',propertyId:'prop_test',status:'NOT_CHECKED'},
 {id:'ev_conflict',propertyId:'prop_test',status:'NOT_CHECKED'},
 {id:'ev_other',propertyId:'prop_test',status:'NOT_CHECKED'},
 {id:'ev_other_property',propertyId:'prop_other',status:'NOT_CHECKED'}
];
const verifiedRows=makeEvidenceRows();
const verifiedUpdate=applyEvidenceResult(verifiedRows,verificationCase,'VERIFIED','reviewer');
const conflictRows=makeEvidenceRows();
const conflictUpdate=applyEvidenceResult(conflictRows,verificationCase,'CONFLICT','reviewer');
const partialRows=makeEvidenceRows();
const partialUpdate=applyEvidenceResult(partialRows,verificationCase,'PARTIALLY_VERIFIED','reviewer');
const unverifiedRows=makeEvidenceRows();
const unverifiedUpdate=applyEvidenceResult(unverifiedRows,verificationCase,'UNVERIFIED','reviewer');
const evidenceSyncChecks=[
 ['verification result updates only linked evidence on the same property',verifiedUpdate.updatedCount===2&&verifiedRows[2].status==='NOT_CHECKED'&&verifiedRows[3].status==='NOT_CHECKED'],
 ['VERIFIED result maps to VERIFIED evidence status',verifiedRows[0].status==='VERIFIED'&&verifiedRows[0].verificationMethod==='HUMAN_REVIEW'],
 ['PARTIALLY_VERIFIED result maps to PARTIALLY_VERIFIED evidence status',partialUpdate.status==='PARTIALLY_VERIFIED'&&partialRows[1].status==='PARTIALLY_VERIFIED'],
 ['UNVERIFIED result maps to UNRESOLVED evidence status',unverifiedUpdate.status==='UNRESOLVED'&&unverifiedRows[0].status==='UNRESOLVED'],
 ['CONFLICT result maps to CONFLICTING evidence status',conflictUpdate.status==='CONFLICTING'&&conflictRows[1].status==='CONFLICTING'],
 ['verification result preserves linked evidence IDs in response summary',verifiedUpdate.evidenceIds.includes('ev_linked')&&verifiedUpdate.evidenceIds.includes('ev_conflict')]
];
let evidenceSyncPass=0;for(const [n,ok] of evidenceSyncChecks){console.log(`${ok?'PASS':'FAIL'}: ${n}`);if(ok)evidenceSyncPass++;}
console.log(`Verification result evidence-sync tests: ${evidenceSyncPass}/${evidenceSyncChecks.length} PASS`);
if(evidenceSyncPass!==evidenceSyncChecks.length)process.exit(1);


// ABPAS runtime fetch must distinguish a valid empty table from an unrecognized response.
const {parseAbpasLayoutHtml,extractAbpasClientRouteCandidates,extractAbpasRequestCandidates,extractAbpasDynamicRequestCallShapes}=require('./source-connectors');
const abpasHeader='<table><tr><th>S.No</th><th>Ulb</th><th>Zone</th><th>Ward</th><th>Colony Name</th><th>Layout Name</th></tr>';
const abpasParsed=parseAbpasLayoutHtml(abpasHeader+'<tr><td>1</td><td>JABALPUR</td><td>2</td><td>4</td><td>TEST COLONY</td><td>TEST LAYOUT.pdf</td></tr></table>');
const abpasEmpty=parseAbpasLayoutHtml(abpasHeader+'<tr><td colspan="6">No data available</td></tr></table>');
const abpasUnknown=parseAbpasLayoutHtml('<html><head><title>Access Denied</title></head><body>Request could not be processed</body></html>');
const abpasShell=parseAbpasLayoutHtml('<html><head><title>ABPAS 3.0</title><script defer src="/assets/index-abc123.js?build=42"></script></head><body>ABPAS 3.0</body></html>');
const abpasFiltered=parseAbpasLayoutHtml(abpasHeader+'<tr><td>1</td><td>JABALPUR</td><td>2</td><td>4</td><td>TEST COLONY</td><td>TEST LAYOUT.pdf</td></tr><tr><td>2</td><td>JABALPUR</td><td>3</td><td>5</td><td>OTHER COLONY</td><td>OTHER LAYOUT.pdf</td></tr></table>',{ulb:'JABALPUR',zone:'2',ward:'4',colonyName:'TEST',layoutName:'TEST LAYOUT'});
const abpasChecks=[
 ['ABPAS recognized layout table extracts published rows',abpasParsed.ok&&abpasParsed.totalPublishedRows===1&&abpasParsed.records[0].colonyName==='TEST COLONY'],
 ['ABPAS recognized empty table is distinguishable from parser failure',abpasEmpty.ok&&abpasEmpty.parseStatus==='VALID_EMPTY_TABLE'&&abpasEmpty.totalPublishedRows===0],
 ['ABPAS unrecognized HTML is not reported as zero published layouts',!abpasUnknown.ok&&abpasUnknown.parseStatus==='UNRECOGNIZED_HTML'&&abpasUnknown.totalPublishedRows===null],
 ['ABPAS unrecognized response exposes safe page diagnostics',abpasUnknown.diagnostics?.pageTitle==='Access Denied'&&abpasUnknown.diagnostics?.hasAccessDeniedSignal===true&&typeof abpasUnknown.diagnostics.bodyTextPreview==='string'],
 ['ABPAS shell diagnostics expose bounded script paths without query strings',abpasShell.diagnostics?.scriptSources?.length===1&&abpasShell.diagnostics.scriptSources[0]==='/assets/index-abc123.js'],
 ['ABPAS filters combine ULB, Zone, Ward, Colony and Layout fields',abpasFiltered.ok&&abpasFiltered.matched===1&&abpasFiltered.records[0].ward==='4'&&Object.keys(abpasFiltered.appliedFilters).length===5]
];
let abpasPass=0;for(const [n,ok] of abpasChecks){console.log(`${ok?'PASS':'FAIL'}: ${n}`);if(ok)abpasPass++;}
console.log(`ABPAS parser diagnostics tests: ${abpasPass}/${abpasChecks.length} PASS`);

const abpasJdaHtml=abpasHeader+'<tr><td>1</td><td>JABALPUR</td><td>2</td><td>18</td><td>JDA SCHEME NO. 6</td><td>JDA SCHEME NO. 6</td></tr><tr><td>2</td><td>JABALPUR</td><td>2</td><td>19</td><td>JDA SCHEME NO. 7</td><td>JDA SCHEME NO. 7</td></tr></table>';
const abpasJdaFiltered=parseAbpasLayoutHtml(abpasJdaHtml,{ulb:'JABALPUR',colonyName:'JDA SCHEME NO. 6',layoutName:'JDA SCHEME NO. 6'});
const abpasUnfiltered=parseAbpasLayoutHtml(abpasJdaHtml);
const abpasRealNameChecks=[
 ['ABPAS JDA Scheme No. 6 fixture matches both Colony and Layout names',abpasJdaFiltered.ok&&abpasJdaFiltered.matched===1&&abpasJdaFiltered.records[0].colonyName==='JDA SCHEME NO. 6'&&abpasJdaFiltered.records[0].layoutName==='JDA SCHEME NO. 6'],
 ['ABPAS unfiltered preview reports total matched rows rather than zero',abpasUnfiltered.ok&&abpasUnfiltered.matched===2&&abpasUnfiltered.totalPublishedRows===2&&abpasUnfiltered.records.length===2]
];
let abpasRealPass=0;for(const [n,ok] of abpasRealNameChecks){console.log(`${ok?'PASS':'FAIL'}: ${n}`);if(ok)abpasRealPass++;}
console.log(`ABPAS JDA name and count regression tests: ${abpasRealPass}/${abpasRealNameChecks.length} PASS`);
if(abpasRealPass!==abpasRealNameChecks.length)process.exit(1);

if(abpasPass!==abpasChecks.length)process.exit(1);

const abpasBundleRoutes=extractAbpasClientRouteCandidates('const a="/api/layout/search";const b="/api/colony/list?token=hidden";const c="/assets/logo.svg";');
const abpasRequestCandidates=extractAbpasRequestCandidates('const page="/layout-update";fetch("/api/layout/search",{method:"GET"});axios.post("/layout-update",payload);fetch("https://evil.example/api/layout",{method:"GET"});');
const abpasDynamicShapes=extractAbpasDynamicRequestCallShapes('fetch(apiClient);axios.get(endpoint.url);xhr.open("GET",requestPath);');
const abpasBundleChecks=[
 ['ABPAS bundle inspection extracts only route-like API candidates',abpasBundleRoutes.includes('/api/layout/search')&&abpasBundleRoutes.includes('/api/colony/list')&&!abpasBundleRoutes.some(x=>x.includes('?'))],
 ['ABPAS bundle inspection excludes unrelated asset paths',!abpasBundleRoutes.includes('/assets/logo.svg')],
 ['ABPAS request diagnostics distinguish request calls from page-route strings',abpasRequestCandidates.some(x=>x.path==='/api/layout/search'&&x.method==='FETCH')&&abpasRequestCandidates.some(x=>x.path==='/layout-update'&&x.method==='POST')],
 ['ABPAS request diagnostics exclude cross-origin requests',!abpasRequestCandidates.some(x=>x.path.includes('evil.example'))],
 ['ABPAS dynamic request diagnostics report variable-based fetch and axios/XHR call shapes',abpasDynamicShapes.some(x=>x.method==='FETCH'&&x.argumentKind==='IDENTIFIER'&&x.count===1)&&abpasDynamicShapes.some(x=>x.method==='GET'&&x.argumentKind==='MEMBER'&&x.count===1)&&abpasDynamicShapes.some(x=>x.method==='XHR'&&x.argumentKind==='IDENTIFIER'&&x.count===1)]
];
let abpasBundlePass=0;for(const [n,ok] of abpasBundleChecks){console.log(`${ok?'PASS':'FAIL'}: ${n}`);if(ok)abpasBundlePass++;}
console.log(`ABPAS client bundle route diagnostics: ${abpasBundlePass}/${abpasBundleChecks.length} PASS`);
if(abpasBundlePass!==abpasBundleChecks.length)process.exit(1);


const abpasSearchModule = require('./abpas-property-search');
const abpasSearchRouteChecks = [
 ['ABPAS public property search route is exposed', server.includes("/api/public-data/abpas-search") && server.includes('searchAbpasArcgisProperties')],
 ['ABPAS public property search is imported as a separate read-only module', server.includes("require('./abpas-property-search')") && abpasSearchModule.AREAS.BARELA === '0429' && abpasSearchModule.AREAS.KATANGI === '0435'],
 ['ABPAS public property search has bounded result count and explicit source caveat', abpasSearchModule.MAX_RESULTS === 25 && abpasSearchModule.OUT_FIELDS.includes('plotno')],
 ['ABPAS public property search supports bounded pagination', abpasSearchModule.MAX_PAGES === 20 && server.includes('page:req.query.page')]
];
let abpasSearchRoutePass = 0;
for (const [name, ok] of abpasSearchRouteChecks) { console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`); if (ok) abpasSearchRoutePass++; }
console.log(`ABPAS property search route smoke checks: ${abpasSearchRoutePass}/${abpasSearchRouteChecks.length} PASS`);
if (abpasSearchRoutePass !== abpasSearchRouteChecks.length) process.exit(1);
