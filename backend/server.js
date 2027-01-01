const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 10000;
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const FRONTEND = path.join(ROOT, 'frontend');
const { listSources, getSource, health: sourceHealth, readiness: sourceReadiness } = require('./source-registry');
const { connectorStatus, connectorReadiness, runConnector } = require('./source-connectors');
const { fetchAbpasPublicDiagnostic } = require('./abpas-public-diagnostic');
const { fetchAbpasArcgisDataAudit } = require('./abpas-arcgis-data-audit');
const { searchAbpasArcgisProperties } = require('./abpas-property-search');
const { decisionIntelligence, isUnresolvedEvidenceStatus } = require('./decision-intelligence');
const { buyerDecisionAssistant } = require('./buyer-decision-assistant');
const { buildTransactionReadiness } = require('./transaction-readiness');
const { buildPortfolio, comparePortfolio } = require('./portfolio-intelligence');
const { buildScenarioIntelligence } = require('./scenario-intelligence');
const { buildEvidenceGraph } = require('./evidence-graph');
const { buildSchemeEvidenceGraph } = require('./scheme-evidence-graph');
const { buildWatchtower } = require('./evidence-watchtower');
const { buildDecisionReassessment } = require('./decision-reassessment');
const { buildActionOrchestration } = require('./action-orchestration');
const { buildPropertyTimeline } = require('./property-timeline');
const { buildSnapshot, compareSnapshots } = require('./evidence-snapshot');
const { buildProvenance, verifyProvenance } = require('./provenance');
const { buildVerificationCase, appendEvent, applyResult, applyEvidenceResult, buildWorkspace, STATUSES, RESULTS } = require('./verification-workflow');
const { isUnattestedVerifiedWrite } = require('./verification-authorization');
const { SupabaseReviewerKeyStore } = require('./supabase-reviewer-key-store');
const { createReviewerKeyAdminRouter } = require('./reviewer-key-admin-routes');
const { SupabaseLeadStore } = require('./supabase-lead-store');
const { assertLeadStorageConfig } = require('./lead-storage-config-guard');
const { SupabaseNarmadaAuditStore } = require('./supabase-narmada-audit-store');
const { createNarmadaXReviewRouter } = require('./narmada-x-review-routes');
const { createWhatsAppWebhookRouter } = require('./whatsapp-webhook');
const legalIntelligenceRouter = require('./legal-intelligence-routes');
const { createDocumentAnalysisRouter } = require('./document-intelligence');
const files = {
  properties: path.join(DATA, 'properties.json'),
  evidence: path.join(DATA, 'evidence.json'),
  audit: path.join(DATA, 'audit.json'),
  documents: path.join(DATA, 'documents.json'),
  gis: path.join(DATA, 'gis_layers.json'),
  users: path.join(DATA, 'users.json'),
  user_property_interest: path.join(DATA, 'user_property_interest.json'),
  reports: path.join(DATA, 'reports.json'),
  actions: path.join(DATA, 'actions.json'),
  timeline: path.join(DATA, 'timeline.json'),
  snapshots: path.join(DATA, 'snapshots.json'),
  provenance: path.join(DATA, 'provenance.json'),
  consultations: path.join(DATA, 'consultations.json'),
  verification_cases: path.join(DATA, 'verification_cases.json'),
  crm_events: path.join(DATA, 'crm_events.json'),
  consents: path.join(DATA, 'consents.json'),
  buyers: path.join(DATA, 'buyers.json'),
  buyer_activity: path.join(DATA, 'buyer_activity.json'),
  lead_submissions: path.join(DATA, 'lead_submissions.json'),
  site_visits: path.join(DATA, 'site_visits.json')
};

const corsOrigin = String(process.env.CORS_ORIGIN || '').trim();
const corsOptions = { origin: corsOrigin ? (corsOrigin.includes(',') ? corsOrigin.split(',').map(x => x.trim()).filter(Boolean) : corsOrigin) : false };
app.use(cors(corsOptions));
app.disable('x-powered-by');
app.use((req,res,next)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','SAMEORIGIN');
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies','none');
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '1mb', verify: (req, res, buffer) => { req.rawBody = Buffer.from(buffer); } }));
const { createApiSecurityGuard } = require('./api-security');
app.use(createApiSecurityGuard({ isAuthorized: leadAdminAuthorized }));
app.use('/api', createDocumentAnalysisRouter());
app.use('/webhooks/whatsapp', createWhatsAppWebhookRouter({ eventStore: new SupabaseLeadStore(), onLeadReady: createWhatsAppLeadFromIntake, onOptOut: withdrawWhatsAppConsent }));
app.use('/api/legal-intelligence', legalIntelligenceRouter);
app.use('/api/narmada-x/reviewer-keys', createReviewerKeyAdminRouter({ keyStore: new SupabaseReviewerKeyStore() }));
app.use('/api/narmada-x/review', createNarmadaXReviewRouter({
  keyStore: new SupabaseReviewerKeyStore(),
  appendAudit: (...args) => new SupabaseNarmadaAuditStore().appendNarmadaAuditEvent(...args)
}));
app.use(express.static(FRONTEND));

function read(name) { return JSON.parse(fs.readFileSync(files[name], 'utf8')); }
function write(name, value) { fs.writeFileSync(files[name], JSON.stringify(value, null, 2)); }
function id(prefix) { return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`; }
function audit(action, entityId, details = {}) {
  const rows = read('audit');
  rows.push({ id: id('aud'), action, entityId, details, createdAt: new Date().toISOString() });
  write('audit', rows.slice(-500));
}

const VALID_ACTION_STATUS = new Set(['OPEN','ACKNOWLEDGED','COMPLETED','DISMISSED']);
const VALID_STATUS = ['VERIFIED', 'PARTIALLY_VERIFIED', 'UNRESOLVED', 'CONFLICTING', 'NOT_CHECKED'];
const VALID_CONFIDENCE = ['HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'];
const DECISIONS = ['PROCEED', 'PROCEED_AFTER_VERIFICATION', 'REVIEW_NEGOTIATE', 'HOLD', 'ESCALATE'];
const DOC_TYPES = ['AGREEMENT','SALE_DEED','ALLOTMENT','RERA','TITLE_RECORD','APPROVAL','OTHER'];
const CLAUSE_PATTERNS = [
  { code: 'UNILATERAL_CHANGE', label: 'Unilateral change / modification', pattern: /builder|developer.{0,80}(may|can).{0,40}(change|modify|alter)|change.{0,40}(plan|specification)/i, action: 'Review whether changes require buyer consent and whether an exit/refund remedy exists.' },
  { code: 'REFUND_RESTRICTION', label: 'Refund / cancellation restriction', pattern: /(no|non).{0,20}refund|refund.{0,40}(not|shall not)|cancell?ation.{0,50}(forfeit|non-refundable)/i, action: 'Check cancellation, forfeiture, and refund conditions against the transaction documents.' },
  { code: 'LIABILITY_LIMIT', label: 'Liability limitation', pattern: /(liability|liable).{0,80}(limited|limit|maximum|cap)/i, action: 'Review the liability cap, exclusions, and remedies available to the buyer.' },
  { code: 'POSSESSION_DELAY', label: 'Possession / delay clause', pattern: /(possession|handover).{0,80}(delay|delayed|extension|grace)/i, action: 'Check the contractual possession date, extensions, and delay consequences.' },
  { code: 'JURISDICTION', label: 'Jurisdiction clause', pattern: /jurisdiction.{0,80}(exclusive|only|shall)/i, action: 'Verify the stated jurisdiction and dispute-resolution mechanism with professional advice.' }
];

function ensureDataFile(name, fallback=[]) { if (!fs.existsSync(files[name])) write(name, fallback); }
ensureDataFile('documents');
ensureDataFile('gis');
ensureDataFile('users');
ensureDataFile('user_property_interest');
ensureDataFile('reports');
ensureDataFile('actions');
ensureDataFile('timeline');
ensureDataFile('snapshots');
ensureDataFile('provenance');
ensureDataFile('consultations');
ensureDataFile('verification_cases');
ensureDataFile('crm_events');
ensureDataFile('consents');
ensureDataFile('buyers');
ensureDataFile('buyer_activity');
ensureDataFile('lead_submissions');
ensureDataFile('site_visits');

const supabaseLeadStore = new SupabaseLeadStore();
async function listLeads() { return supabaseLeadStore.configured ? supabaseLeadStore.listLeads() : read('lead_submissions'); }
async function getLead(leadId) {
  if (supabaseLeadStore.configured) return supabaseLeadStore.getLead(leadId);
  return read('lead_submissions').find(x => x.leadId === leadId) || null;
}
async function persistLead(lead) {
  if (supabaseLeadStore.configured) return supabaseLeadStore.saveLead(lead);
  const rows = read('lead_submissions');
  const index = rows.findIndex(x => x.leadId === lead.leadId);
  if (index >= 0) rows[index] = lead; else rows.push(lead);
  write('lead_submissions', rows.slice(-2000));
  return lead;
}
async function listVisits(leadId) {
  if (supabaseLeadStore.configured) return supabaseLeadStore.listVisits(leadId);
  return read('site_visits').filter(x => !leadId || x.leadId === leadId);
}
async function getVisit(visitId) {
  if (supabaseLeadStore.configured) return supabaseLeadStore.getVisit(visitId);
  return read('site_visits').find(x => x.visitId === visitId) || null;
}
async function persistVisit(visit) {
  if (supabaseLeadStore.configured) return supabaseLeadStore.saveVisit(visit);
  const rows = read('site_visits');
  const index = rows.findIndex(x => x.visitId === visit.visitId);
  if (index >= 0) rows[index] = visit; else rows.push(visit);
  write('site_visits', rows.slice(-5000));
  return visit;
}

function detectClauses(text='') {
  return CLAUSE_PATTERNS.filter(x => x.pattern.test(text)).map(x => ({ code:x.code, label:x.label, matched:true, action:x.action }));
}
function haversineKm(a,b) {
  if (!a || !b || a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const r=6371, toRad=v=>v*Math.PI/180; const dLat=toRad(b.lat-a.lat), dLng=toRad(b.lng-a.lng);
  const h=Math.sin(dLat/2)**2+Math.cos(toRad(a.lat))*Math.cos(toRad(b.lat))*Math.sin(dLng/2)**2;
  return r*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
}
function parseDate(value) { const d = new Date(value); return Number.isNaN(d.getTime()) ? null : d; }
function evidenceFreshness(e) {
  const d=parseDate(e.observedAt); if(!d) return {label:'UNKNOWN', ageDays:null};
  const age=Math.max(0, Math.floor((Date.now()-d.getTime())/86400000));
  return { label: age<=30?'FRESH':age<=180?'AGING':'STALE', ageDays:age };
}
function normalizeObservation(value) { return String(value||'').trim().toLowerCase().replace(/\s+/g,' '); }
function crossCheckEvidence(propertyId) {
  const rows=read('evidence').filter(e=>e.propertyId===propertyId);
  const groups={};
  for(const e of rows){ const key=String(e.dimension||'UNKNOWN').toUpperCase(); (groups[key] ||= []).push(e); }
  const conflicts=[];
  for(const [dimension,items] of Object.entries(groups)) {
    const byObs={}; for(const e of items){ const o=normalizeObservation(e.observation); if(o) (byObs[o] ||= []).push(e); }
    const variants=Object.entries(byObs).filter(([,v])=>v.length);
    if(variants.length>1 && items.length>1) conflicts.push({dimension, variants:variants.map(([observation,ev])=>({observation,evidenceIds:ev.map(x=>x.id),sources:ev.map(x=>x.sourceKey||x.source)}))});
  }
  return {propertyId,evidenceCount:rows.length,conflicts,conflictCount:conflicts.length,checkedAt:new Date().toISOString()};
}
function evidenceIntelligence(propertyId) {
  const rows=read('evidence').filter(e=>e.propertyId===propertyId);
  const freshness=rows.map(e=>({evidenceId:e.id, ...evidenceFreshness(e)}));
  const conflicts=crossCheckEvidence(propertyId);
  const sourceCounts={}; rows.forEach(e=>{const k=e.sourceKey||e.source||'UNKNOWN'; sourceCounts[k]=(sourceCounts[k]||0)+1;});
  return {propertyId,generatedAt:new Date().toISOString(),evidenceCount:rows.length,freshness,sourceCounts,conflicts,principle:'NO EVIDENCE ≠ NEGATIVE EVIDENCE'};
}


function propertyIntelligence(propertyId) {
  const property = read('properties').find(p => p.id === propertyId || p.propertyId === propertyId);
  if (!property) return null;
  const rows = read('evidence').filter(e => e.propertyId === property.id);
  const dimensions = ['TITLE','LEGAL','FINANCIAL','PLANNING','INFRASTRUCTURE','WATER','DOCUMENT','PROJECT'];
  const byDim = {};
  const findings = [];
  const gaps = [];
  const freshnessSummary = { FRESH: 0, AGING: 0, STALE: 0, UNKNOWN: 0 };
  for (const d of dimensions) {
    const items = rows.filter(e => String(e.dimension || '').toUpperCase() === d);
    const fresh = items.map(e => evidenceFreshness(e));
    fresh.forEach(x => freshnessSummary[x.label]++);
    const statuses = [...new Set(items.map(e => e.status || 'NOT_CHECKED'))];
    const confidences = [...new Set(items.map(e => e.confidence || 'UNKNOWN'))];
    const conflicts = items.length > 1 && new Set(items.map(e => normalizeObservation(e.observation)).filter(Boolean)).size > 1;
    const verifiedCount = items.filter(e => e.status === 'VERIFIED').length;
    const unresolvedCount = items.filter(e => ['UNRESOLVED','CONFLICTING','NOT_CHECKED'].includes(e.status)).length;
    byDim[d] = { evidenceCount: items.length, statuses, confidences, verifiedCount, unresolvedCount, conflictObserved: conflicts,
      evidenceIds: items.map(e => e.id), freshness: fresh };
    if (!items.length) gaps.push({ dimension: d, reason: 'NO_EVIDENCE', action: 'Collect and verify authoritative evidence for this dimension.' });
    else if (conflicts || statuses.some(x => ['UNRESOLVED','CONFLICTING'].includes(x))) gaps.push({ dimension: d, reason: conflicts ? 'CONFLICTING_OBSERVATIONS' : 'UNRESOLVED_EVIDENCE', action: 'Resolve the conflicting or unresolved records before relying on this dimension.' });
    else if (items.some((e, i) => fresh[i].label === 'STALE')) gaps.push({ dimension: d, reason: 'STALE_EVIDENCE', action: 'Refresh the relevant source record before decision use.' });
    if (verifiedCount) findings.push({ dimension: d, type: 'VERIFIED_EVIDENCE_PRESENT', evidenceCount: verifiedCount, confidence: confidences.includes('HIGH') ? 'HIGH' : confidences.includes('MEDIUM') ? 'MEDIUM' : 'LOW_OR_UNKNOWN' });
  }
  const conflicts = crossCheckEvidence(property.id);
  const assessmentResult = assessment(property.id);
  return {
    propertyId: property.id,
    propertyReference: property.propertyId,
    generatedAt: new Date().toISOString(),
    decision: assessmentResult.decision,
    evidenceCoverage: { dimensionsCovered: dimensions.filter(d => byDim[d].evidenceCount > 0).length, totalDimensions: dimensions.length, evidenceCount: rows.length },
    dimensions: byDim,
    findings,
    verificationGaps: gaps,
    conflicts,
    freshnessSummary,
    explanation: 'This is an evidence-based summary of collected records. Missing evidence is not treated as a negative finding, and derived calculations are not treated as authoritative records.',
    nextActions: gaps.slice(0, 8).map(g => ({ dimension: g.dimension, action: g.action })),
    confidencePrinciple: 'Confidence reflects the available evidence and verification state; it is not a guarantee of title, value, safety, or future returns.'
  };
}

function buildDecisionIntelligence(propertyId) {
  const property = read('properties').find(p => p.id === propertyId || p.propertyId === propertyId);
  if (!property) return null;
  const evidence = read('evidence').filter(e => e.propertyId === property.id);
  const assessmentResult = assessment(property.id);
  const evidenceIntel = evidenceIntelligence(property.id);
  return decisionIntelligence(property.id, property, evidence, assessmentResult, evidenceIntel);
}

function report(propertyId) {
  const props=read('properties'); const p=props.find(x=>x.id===propertyId || x.propertyId===propertyId); if(!p) return null;
  const ev=read('evidence').filter(x=>x.propertyId===p.id); const docs=read('documents').filter(x=>x.propertyId===p.id);
  const layers=read('gis').filter(x=>x.propertyId===p.id); const a=assessment(p.id);
  const intelligence=evidenceIntelligence(p.id); const propertyIntel=propertyIntelligence(p.id); const decisionIntel=buildDecisionIntelligence(p.id); const buyerAssistant=buyerDecisionAssistant({property:p,buyer:{},evidence:ev,decisionIntelligence:decisionIntel}); const transactionReadiness=buildTransactionReadiness({property:p,evidence:ev,documents:docs,gis:layers,buyerAssistant,decisionIntelligence:decisionIntel}); const watchtower=buildWatchtower({property:p,evidence:ev,assessment:a,propertyIntelligence:propertyIntel}); const scenarioIntelligence=buildScenarioIntelligence({property:p,evidence:ev,assessment:a,propertyIntelligence:propertyIntel}); const decisionReassessment=buildDecisionReassessment({property:p,evidence:ev,assessment:a,watchtower,scenarioIntelligence}); const actionOrchestration=buildActionOrchestration({property:p,watchtower,decisionReassessment,existingActions:read('actions').filter(x=>x.propertyId===p.id)}); const propertyTimeline=buildPropertyTimeline({property:p,evidence:ev,reports:read('reports').filter(x=>x.property?.id===p.id),audit:read('audit').filter(x=>x.entityId===p.id || x.details?.propertyId===p.id),actions:read('actions').filter(x=>x.propertyId===p.id),documents:docs,gis:layers}); const snapshots=read('snapshots').filter(x=>x.propertyId===p.id); const verificationWorkspace=buildWorkspace({property:p,cases:read('verification_cases').filter(x=>x.propertyId===p.id),evidence:ev}); return { reportId:id('rpt'), version:3, generatedAt:new Date().toISOString(), property:p, executiveSnapshot:{ decision:a.decision, evidenceCount:ev.length, documentCount:docs.length, gisLayerCount:layers.length, conflictCount:intelligence.conflicts.conflictCount, coverage:propertyIntel.evidenceCoverage, principle:'NO EVIDENCE ≠ NEGATIVE EVIDENCE' }, assessment:a, evidenceIntelligence:intelligence, propertyIntelligence:propertyIntel, decisionIntelligence:decisionIntel, buyerDecisionAssistant:buyerAssistant, transactionReadiness, evidenceGraph:buildEvidenceGraph({property:p,evidence:ev,assessment:a,propertyIntelligence:propertyIntel}), evidenceWatchtower:watchtower, scenarioIntelligence, decisionReassessment, actionOrchestration, propertyTimeline, snapshotSummary:{count:snapshots.length,latest:snapshots[0]||null}, verificationWorkspace, provenanceSummary:buildProvenance({property:p,evidence:ev,documents:docs,gis:layers,audit:read('audit').filter(x=>x.entityId===p.id||x.details?.propertyId===p.id),actions:read('actions').filter(x=>x.propertyId===p.id),verificationCases:read('verification_cases')?.filter(x=>x.propertyId===p.id)||[]}), documents:docs, gis:layers, evidence:ev, evidenceIds:ev.map(x=>x.id), sourceReferences:[...new Set(ev.map(x=>x.sourceKey||x.source).filter(Boolean))], unresolved:ev.filter(x=>isUnresolvedEvidenceStatus(x?.status)), disclaimer:'This report organizes available evidence. It is not a legal opinion, title certificate, valuation guarantee, or prediction of future returns.' };
}

function assessment(propertyId) {
  const props = read('properties');
  const property = props.find(p => p.id === propertyId);
  if (!property) return null;
  const evidence = read('evidence').filter(e => e.propertyId === propertyId);
  const dimensions = ['TITLE','LEGAL','FINANCIAL','PLANNING','INFRASTRUCTURE','WATER','DOCUMENT','PROJECT'];
  const byDim = Object.fromEntries(dimensions.map(d => [d, evidence.filter(e => e.dimension === d)]));
  const risks = {};
  for (const d of dimensions) {
    const rows = byDim[d];
    if (!rows.length) risks[d] = { status: 'NOT_CHECKED', confidence: 'UNKNOWN', evidenceCount: 0 };
    else {
      const statuses = new Set(rows.map(r => r.status || 'NOT_CHECKED'));
      const confidence = rows.some(r => r.confidence === 'HIGH') ? 'HIGH' : rows.some(r => r.confidence === 'MEDIUM') ? 'MEDIUM' : rows.some(r => r.confidence === 'LOW') ? 'LOW' : 'UNKNOWN';
      // Safety gate: evidence presence alone never makes a dimension VERIFIED.
      // NOT_CHECKED / UNKNOWN evidence must remain unresolved until explicitly verified.
      const status = statuses.has('CONFLICTING') ? 'CONFLICTING'
        : statuses.has('UNRESOLVED') ? 'UNRESOLVED'
        : statuses.has('NOT_CHECKED') ? 'NOT_CHECKED'
        : statuses.has('PARTIALLY_VERIFIED') ? 'PARTIALLY_VERIFIED'
        : statuses.size > 0 && [...statuses].every(s => s === 'VERIFIED') ? 'VERIFIED'
        : 'NOT_CHECKED';
      risks[d] = { status, confidence, evidenceCount: rows.length };
    }
  }
  const { evaluateAssessmentDecision } = require('./decision-gate');
  const { unresolved, decision } = evaluateAssessmentDecision(risks);
  return { propertyId, generatedAt: new Date().toISOString(), dimensions: risks, decision, principle: 'NO EVIDENCE ≠ NEGATIVE EVIDENCE' };
}


function n(value) { if (value === null || value === undefined || value === '') return null; const x=Number(String(value).replace(/[^0-9.\-]/g,'')); return Number.isFinite(x)?x:null; }
function arr(value) { return Array.isArray(value) ? value : (value ? [value] : []); }
function buyerProfile(body={}) { return { buyerId: body.buyerId || id('buyer'), name: body.name || '', budgetMin:n(body.budgetMin), budgetMax:n(body.budgetMax ?? body.budget), locations:arr(body.locations), propertyTypes:arr(body.propertyTypes), purpose:String(body.purpose||'GENERAL').toUpperCase(), budgetBand:['LOW','MEDIUM','HIGH'].includes(String(body.budgetBand||'').toUpperCase())?String(body.budgetBand).toUpperCase():null, sizeMin:n(body.sizeMin), sizeMax:n(body.sizeMax), timeline:body.timeline||null, priorities:arr(body.priorities), dealBreakers:arr(body.dealBreakers), riskPreference:String(body.riskPreference||'UNKNOWN').toUpperCase(), createdAt:body.createdAt||new Date().toISOString(), updatedAt:new Date().toISOString() }; }
function parseBuyerQuery(q='') {
  const text=String(q).trim(); const low=text.toLowerCase();
  const out={query:text,locations:[],propertyTypes:[],purpose:null,budgetMax:null,sizeMin:null,sizeMax:null,needsFollowUp:[]};
  const locPatterns=[
    /(?:^|\s)(?:in|at)\s+([a-z][a-z .,-]{2,60}?)(?=\s+(?:for|ke|tak|under|below|around|upto|up to|chahiye|hai|mein|me|$))/i,
    /^([a-z][a-z .-]{2,40}?)\s+(?:mein|me)\b/i,
    /^(.{2,40}?)\s+(?:में|मे)(?=\s|$|[,.-])/u,
    /\b([a-z][a-z .-]{2,40}?)\s+(?:mein|me)\b/i
  ];
  for(const re of locPatterns){ const m=text.match(re); if(m?.[1]){ const value=m[1].trim().replace(/[.,]+$/,''); if(value && !/^(investment|residential|commercial|property|plot|flat|house)$/i.test(value)){ out.locations=[value]; break; } } }
  if(/(?:\bduplex\b|\btriplex\b|डुप्लेक्स)/iu.test(text)) out.propertyTypes=['DUPLEX'];
  else if(/(?:\bfarmland\b|\bfarm land\b|\bagricultural land\b|\bagriculture\b|kheti\s+ki\s+zameen|\bkrishi\s+bhoomi\b|कृषि भूमि|खेती की जमीन|कृषि जमीन)/iu.test(text)) out.propertyTypes=['FARMLAND'];
  else if(/(?:\bplot\b|\bland\b|\bsite\b|प्लॉट|जमीन|भूमि)/iu.test(text)) out.propertyTypes=['PLOT'];
  else if(/(?:\bflat\b|\bapartment\b|फ्लैट|अपार्टमेंट)/iu.test(text)) out.propertyTypes=['FLAT'];
  else if(/(?:\bhouse\b|\bhome\b|घर)/iu.test(text)) out.propertyTypes=['HOUSE'];
  if(/investment|invest|निवेश/i.test(low)) out.purpose='INVESTMENT';
  else if(/self[- ]?use|for living|own use|रहने|स्वयं उपयोग/i.test(low)) out.purpose='SELF_USE';
  else if(/commercial|व्यावसाय/i.test(low)) out.purpose='COMMERCIAL';
  else if(/farmhouse|farm house|फार्महाउस/i.test(low)) out.purpose='FARMHOUSE';
  else if(/residen|ghar ke liye|residential/i.test(low)) out.purpose='RESIDENCE';
  const moneyRe=/(?:₹|rs\.?\s*)?([0-9]+(?:\.[0-9]+)?)\s*(crore|cr|करोड़|करod|lakh|lac|लाख|l|k|thousand)(?=\s|$|[.,])/iu;
  const money=text.match(moneyRe);
  if(money){ let v=Number(money[1]); const u=money[2].toLowerCase();
    if(['crore','cr','करोड़','करod'].includes(u)) v*=10000000;
    else if(['lakh','lac','लाख','l'].includes(u)) v*=100000;
    else if(['k','thousand'].includes(u)) v*=1000;
    if(/(?:tak|under|below|upto|up to|budget|बजट|तक|के अंदर|से कम|less than)/i.test(text)) out.budgetMax=v;
  }
  if(out.budgetMax==null){
    const numericBudget=text.match(/(?:budget(?:\s+amount)?|maximum budget|max budget|बजट)\s*(?:[:=₹]|rs\.?|amount)?\s*([0-9][0-9,]*)/iu);
    if(numericBudget) out.budgetMax=Number(numericBudget[1].replace(/,/g,''));
  }
  if(!out.locations.length) out.needsFollowUp.push('LOCATION');
  if(!out.propertyTypes.length) out.needsFollowUp.push('PROPERTY_TYPE');
  if(out.budgetMax==null) out.needsFollowUp.push('BUDGET');
  return out;
}
function propertyTokens(p){ return arr([p.features,p.amenities,p.tags,p.highlights,p.infrastructure,p.connectivity,p.safetyFeatures,p.growthSignals].flat().filter(Boolean)).map(x=>String(x).toLowerCase()); }
function evaluateBuyerPriorities(priorities,p,tokens){
  const aliases={AREA:['area','locality','neighbourhood','neighborhood','location'],DISTANCE:['distance','nearby','close to','km','kilometre','kilometer'],CONNECTIVITY:['connectivity','road access','highway','transport','bus stop','railway','airport','approach road'],PRICE:['price','asking price','rate','budget'],SAFETY:['safety','security','cctv','guard','gated','boundary wall'],GROWTH:['growth','development','infrastructure corridor','upcoming development'],DOCUMENTS:['document','registry','title','khasra','layout','n oc','noc','approval'],INFRASTRUCTURE:['infrastructure','road','electricity','water supply','drainage','sewer','street light']};
  return priorities.map(raw=>{const key=String(raw).toUpperCase(),terms=aliases[key]||[String(raw).toLowerCase()];let available=false;
    if(key==='AREA') available=Boolean(p.location);
    else if(key==='PRICE') available=n(p.price??p.askingPrice)!=null;
    else if(key==='DISTANCE') available=['distanceKm','distanceToCityKm','distanceToMainRoadKm','distanceToTransitKm'].some(k=>n(p[k])!=null)||tokens.some(t=>terms.some(a=>t.includes(a)));
    else if(key==='DOCUMENTS') available=read('documents').some(d=>d.propertyId===p.id)||read('evidence').some(e=>e.propertyId===p.id);
    else available=tokens.some(t=>terms.some(a=>t.includes(a)||a.includes(t)));
    return {priority:key,state:available?'MATCH':'NOT_CONFIRMED',matched:available?[key]:[]};
  });
}
function matchBuyer(b,p) {
  const reasons=[], needs=[]; const price=n(p.price ?? p.askingPrice); const size=n(p.size ?? p.area);
  const loc=String(p.location||'').toLowerCase(); const type=String(p.propertyType||p.type||'').toUpperCase();
  if(b.budgetMax!=null){ if(price==null) needs.push('PROPERTY_PRICE_CONFIRMATION'); else if(price>b.budgetMax) return null; else reasons.push({factor:'BUDGET',state:'MATCH'}); }
  if(b.budgetBand&&!b.budgetMax){ reasons.push({factor:'BUDGET_BAND',state:'NOT_CONFIGURED',value:b.budgetBand}); needs.push('BUDGET_BAND_CONFIRMATION'); }
  if(b.locations?.length){ const hit=b.locations.some(x=>loc.includes(String(x).toLowerCase())); if(!hit) return null; reasons.push({factor:'LOCATION',state:'MATCH'}); }
  if(b.propertyTypes?.length){ if(!type) needs.push('PROPERTY_TYPE_CONFIRMATION'); else if(!b.propertyTypes.includes(type)) return null; else reasons.push({factor:'PROPERTY_TYPE',state:'MATCH'}); }
  if(b.sizeMin!=null||b.sizeMax!=null){ if(size==null) needs.push('SIZE_CONFIRMATION'); else { if(b.sizeMin!=null&&size<b.sizeMin)return null; if(b.sizeMax!=null&&size>b.sizeMax)return null; reasons.push({factor:'SIZE',state:'MATCH'}); } }
  if(b.purpose && b.purpose!=='GENERAL'){
    const pp=String(p.purpose||'').toUpperCase(); if(pp) reasons.push({factor:'PURPOSE',state:pp===b.purpose?'MATCH':'DIFFERENT'}); else needs.push('PURPOSE_CONFIRMATION');
  }
  const tokens=propertyTokens(p);
  const priorities=arr(b.priorities).map(x=>String(x).toUpperCase()).filter(Boolean);
  if(priorities.length){ const checks=evaluateBuyerPriorities(priorities,p,tokens); const hits=checks.filter(x=>x.state==='MATCH').map(x=>x.priority); reasons.push({factor:'PREFERENCES',state:hits.length===priorities.length?'MATCH':hits.length?'PARTIAL_MATCH':'NOT_CONFIRMED',matched:hits,checks}); if(hits.length<priorities.length) needs.push('PREFERENCES_CONFIRMATION'); }
  const ev=read('evidence').filter(e=>e.propertyId===p.id); if(ev.length) reasons.push({factor:'EVIDENCE',state:'AVAILABLE',count:ev.length}); else needs.push('EVIDENCE_NOT_CHECKED');
  const matched=reasons.filter(x=>['BUDGET','LOCATION','PROPERTY_TYPE','SIZE','PURPOSE','PREFERENCES'].includes(x.factor)&&x.state==='MATCH').length; const required=[b.budgetMax!=null||Boolean(b.budgetBand),Boolean(b.locations?.length),Boolean(b.propertyTypes?.length),b.sizeMin!=null||b.sizeMax!=null,b.purpose&&b.purpose!=='GENERAL',priorities.length>0].filter(Boolean).length; const pending=needs.filter(x=>x!=='EVIDENCE_NOT_CHECKED').length; const fit=required>0&&matched===required&&pending===0?'STRONG_FIT':matched>0?'PARTIAL_FIT':'LOW_FIT';
  return {propertyId:p.id,fit,reasons,needsConfirmation:needs,fitBasis:{matchedCriteria:matched,requestedCriteria:required,pendingConfirmations:pending},principle:'Fit measures only the completeness of confirmed buyer-preference matches. It is not a property quality, title, safety, legal verification, or investment score. Evidence availability does not mean evidence is verified.'};
}
function sortDiscovery(rows, sort='relevant') {
  const copy=[...rows];
  if(sort==='price_asc') return copy.sort((a,b)=>(n(a.property.price??a.property.askingPrice)??Infinity)-(n(b.property.price??b.property.askingPrice)??Infinity));
  if(sort==='size') return copy.sort((a,b)=>(n(b.property.size??b.property.area)??-Infinity)-(n(a.property.size??a.property.area)??-Infinity));
  if(sort==='updated') return copy.sort((a,b)=>String(b.property.updatedAt||b.property.createdAt||'').localeCompare(String(a.property.updatedAt||a.property.createdAt||'')));
  if(sort==='evidence') return copy.sort((a,b)=>(b.reasons.find(x=>x.factor==='EVIDENCE')?.count||0)-(a.reasons.find(x=>x.factor==='EVIDENCE')?.count||0));
  return copy.sort((a,b)=>({STRONG_FIT:3,PARTIAL_FIT:2,LOW_FIT:1}[b.fit]||0)-({STRONG_FIT:3,PARTIAL_FIT:2,LOW_FIT:1}[a.fit]||0));
}

let abpasDiagnosticCache = null;
let abpasDiagnosticInFlight = null;
const ABPAS_DIAGNOSTIC_CACHE_MS = 5 * 60 * 1000;
app.get('/api/public-diagnostics/abpas', async (req,res) => {
  const now = Date.now();
  if (abpasDiagnosticCache && now - abpasDiagnosticCache.cachedAt < ABPAS_DIAGNOSTIC_CACHE_MS) {
    return res.json({ ...abpasDiagnosticCache.result, cached: true });
  }
  if (!abpasDiagnosticInFlight) {
    abpasDiagnosticInFlight = fetchAbpasPublicDiagnostic()
      .then(result => {
        abpasDiagnosticCache = { result, cachedAt: Date.now() };
        return result;
      })
      .finally(() => { abpasDiagnosticInFlight = null; });
  }
  const result = await abpasDiagnosticInFlight;
  res.json({ ...result, cached: false });
});

let abpasArcgisAuditCache = null;
let abpasArcgisAuditInFlight = null;
const ABPAS_ARCGIS_AUDIT_CACHE_MS = 5 * 60 * 1000;
app.get('/api/public-diagnostics/abpas-arcgis-audit', async (req,res) => {
  const now = Date.now();
  if (abpasArcgisAuditCache && now - abpasArcgisAuditCache.cachedAt < ABPAS_ARCGIS_AUDIT_CACHE_MS) {
    return res.json({ ...abpasArcgisAuditCache.result, cached: true });
  }
  if (!abpasArcgisAuditInFlight) {
    abpasArcgisAuditInFlight = fetchAbpasArcgisDataAudit()
      .then(result => {
        abpasArcgisAuditCache = { result, cachedAt: Date.now() };
        return result;
      })
      .finally(() => { abpasArcgisAuditInFlight = null; });
  }
  const result = await abpasArcgisAuditInFlight;
  res.json({ ...result, cached: false });
});

app.get('/api/public-data/abpas-search', async (req,res) => {
  const result = await searchAbpasArcgisProperties({ area:req.query.area, colony:req.query.colony, plotno:req.query.plotno, wardno:req.query.wardno, page:req.query.page });
  if (!result.ok) return res.status(result.status || 502).json(result);
  res.json(result);
});

// Import one exact public ABPAS record into a separate Property Profile and link its source evidence.
app.post('/api/public-data/abpas-property-profile', async (req,res) => {
  const body=req.body||{};
  const area=String(body.area||'').trim().toUpperCase();
  const objectId=String(body.objectId||'').trim();
  const colony=String(body.colony||'').trim();
  const plotno=String(body.plotno||'').trim();
  const wardno=String(body.wardno||'').trim();
  if(!['BARELA','KATANGI'].includes(area)||!/^\d+$/.test(objectId)||!colony||!plotno) {
    return res.status(400).json({error:'Valid area, objectId, colony and plotno are required'});
  }
  const result=await searchAbpasArcgisProperties({area,colony,plotno,wardno:wardno||undefined,page:1});
  if(!result.ok) return res.status(502).json({error:'ABPAS source lookup failed',sourceResult:result});
  const matches=result.records.filter(x=>String(x.objectid)===objectId&&String(x.plotno||'').trim().toUpperCase()===plotno.toUpperCase());
  if(matches.length!==1) return res.status(409).json({error:'The exact ABPAS record could not be uniquely confirmed. No profile was created.',matchedRecords:matches.length});
  const record=matches[0], properties=read('properties'), evidenceRows=read('evidence');
  const existing=properties.find(p=>p.sourceKey==='MP_ABPAS_ARCGIS'&&String(p.sourceRecordId)===objectId);
  if(existing) return res.status(409).json({error:'This ABPAS record is already imported.',propertyId:existing.id,property:publicPropertyView(existing)});
  const now=new Date().toISOString();
  const name=String(record.colony||colony)+' · Plot '+String(record.plotno||plotno);
  const property={
    id:id('prop'),propertyId:'NX-ABPAS-'+objectId,name,
    location:String(record.colony||colony)+', '+(area==='KATANGI'?'Katangi':'Barela')+', Jabalpur, Madhya Pradesh',
    district:'Jabalpur',tehsil:area==='KATANGI'?'Katangi':'Jabalpur',
    khasra:'',project:String(record.colony||colony),developer:'',
    propertyType:'PLOT',
    ...(Number.isFinite(Number(record.plotarea_sqft))?{size:Number(record.plotarea_sqft)}:{}),
    inventoryStatus:'INACTIVE',recordType:'PUBLIC_RECORD_REFERENCE',
    sourceKey:'MP_ABPAS_ARCGIS',sourceRecordId:objectId,
    abpasRecord:record,createdAt:now,updatedAt:now
  };
  const observation='ABPAS public planning-table record: Area='+area+', Colony='+String(record.colony||'')+', Plot='+String(record.plotno||'')+', Ward='+String(record.wardno||'')+', Plot Area='+String(record.plotarea??'')+' sqm ('+String(record.plotarea_sqft??'')+' sqft), Width='+String(record.plotwidth??'')+' m, Depth='+String(record.plotdepth??'')+' m, Land Use='+String(record.landusename||'')+', Sub Use='+String(record.landsubusename||'')+', Sanction No='+String(record.sanctionno||'')+', Signed Date='+String(record.signeddate||'')+'.';
  const evidence={
    id:id('ev'),propertyId:property.id,dimension:'PLANNING',observation,
    source:'Madhya Pradesh ABPAS public planning table',sourceKey:'MP_ABPAS_ARCGIS',
    reference:'https://urbangis.mp.gov.in/server/rest/services/temp_n/abpas_property_mview/FeatureServer/2/query#objectid='+objectId,
    observedAt:result.checkedAt||now,status:'NOT_CHECKED',confidence:'MEDIUM',
    verificationMethod:'READ_ONLY_PUBLIC_ARCGIS_QUERY',
    rawEvidenceRef:JSON.stringify(record),
    notes:'Imported public planning-table observation. Exact plot identity, current approval, title and ownership require independent verification. NO EVIDENCE ≠ NEGATIVE EVIDENCE.',
    createdAt:now
  };
  properties.unshift(property);evidenceRows.push(evidence);
  write('properties',properties);write('evidence',evidenceRows);
  audit('ABPAS_PUBLIC_RECORD_IMPORTED',property.id,{sourceKey:'MP_ABPAS_ARCGIS',objectId,area,plotno});
  res.status(201).json({ok:true,property:publicPropertyView(property),propertyId:property.id,sourceRecordId:objectId,evidenceId:evidence.id,status:'NOT_CHECKED',message:'ABPAS record imported as a separate Property Profile and linked to PLANNING evidence.'});
});

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'PropVeda AI MVP', version: '1.4.1', modules: ['property_identity','evidence_graph','verification','risk_decision','document_intelligence','gis','reports','crm','consent','automation','source_registry','evidence_ingestion','report_versioning','source_connectors','property_intelligence','decision_intelligence','buyer_decision_assistant','transaction_readiness','portfolio_intelligence','scenario_intelligence','evidence_graph_visualizer','evidence_watchtower','decision_reassessment','action_orchestration','property_timeline','evidence_snapshot_engine','evidence_provenance_chain','verification_case_workspace'] }));
app.get('/api/sources', (req,res) => res.json({ generatedAt:new Date().toISOString(), sources:listSources() }));
app.get('/api/sources/health', (req,res) => res.json({ generatedAt:new Date().toISOString(), sources:sourceHealth() }));
app.get('/api/readiness', (req,res) => res.json({ ...connectorReadiness(), service:'PropVeda AI MVP', version:'1.4.1', sourceRegistry:sourceReadiness(), environment:{ node:process.version, corsConfigured:Boolean(process.env.CORS_ORIGIN), port:Number(PORT) }, runtimeDependencies:{ express:true, cors:true }, productionNote:'Dependency installation and live runtime verification must be completed in the deployment environment.' }));
app.get('/api/sources/:key', (req,res) => { const s=getSource(req.params.key); if(!s) return res.status(404).json({error:'Source not found'}); res.json(s); });
app.get('/api/connectors', (req,res) => res.json({ generatedAt:new Date().toISOString(), connectors:connectorStatus() }));
app.post('/api/properties/:id/source-check/:key', async (req,res) => {
  const property=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!property) return res.status(404).json({error:'Property not found'});
  const result=await runConnector(req.params.key, property);
  if(!result.ok) return res.status(404).json(result);
  audit('SOURCE_CHECK_REQUESTED', property.id, { sourceKey:result.source.key, status:result.connector.status });
  res.json({ generatedAt:new Date().toISOString(), ...result, principle:'NO EVIDENCE ≠ NEGATIVE EVIDENCE' });
});

// Normalizes external/manual source observations into the existing Evidence Graph schema.
app.get('/api/properties/:id/source-check/:key', async (req,res) => {const property=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);if(!property)return res.status(404).json({error:'Property not found'});const result=await runConnector(req.params.key,property);if(!result.ok)return res.status(404).json(result);audit('SOURCE_CHECK_REQUESTED',property.id,{sourceKey:result.source.key,status:result.connector.status,transport:'GET'});res.json({generatedAt:new Date().toISOString(),...result,principle:'NO EVIDENCE ≠ NEGATIVE EVIDENCE'});});

app.post('/api/properties/:id/source-check/:key/ingest', async (req,res) => {
  const property=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!property) return res.status(404).json({error:'Property not found'});
  const key=String(req.params.key||'').toUpperCase();
  const result=await runConnector(key,property);
  if(!result.ok) return res.status(404).json(result);
  if(key!=='MP_ABPAS' || !result.connector.runtimePublicFetch?.ok) {
    return res.status(400).json({error:'Runtime evidence ingest is currently enabled for MP_ABPAS public layout fetch only',result});
  }
  const runtime=result.connector.runtimePublicFetch;
  const rows=read('evidence');
  const added=[];
  for(const record of (runtime.records||[])){
    const reference=String(runtime.url||'')+'#'+String(record.sNo||record.layoutName||'');
    const observation='Published ABPAS layout record: ULB='+String(record.ulb||'')+', Zone='+String(record.zone||'')+', Ward='+String(record.ward||'')+', Colony='+String(record.colonyName||'')+', Layout='+String(record.layoutName||'');
    const exists=rows.some(x=>x.propertyId===property.id && x.sourceKey===key && x.reference===reference);
    if(exists) continue;
    const row={id:id('ev'),propertyId:property.id,dimension:'PLANNING',observation,source:result.source.name,sourceKey:key,reference,observedAt:runtime.observedAt,status:'NOT_CHECKED',confidence:'MEDIUM',verificationMethod:'PUBLIC_HTML_RUNTIME_FETCH',rawEvidenceRef:JSON.stringify(record),notes:'Official public ABPAS layout search observation. Must be reconciled to the exact property/layout before legal or title conclusions.',createdAt:new Date().toISOString()};
    rows.push(row); added.push(row);
  }
  write('evidence',rows);
  audit('SOURCE_EVIDENCE_INGESTED',property.id,{sourceKey:key,transport:'PUBLIC_HTML_RUNTIME_FETCH',added:added.length,matched:runtime.matched,totalPublishedRows:runtime.totalPublishedRows});
  res.status(201).json({generatedAt:new Date().toISOString(),sourceKey:key,propertyId:property.id,added:added.length,matched:runtime.matched,totalPublishedRows:runtime.totalPublishedRows,evidence:added,principle:'NO EVIDENCE ≠ NEGATIVE EVIDENCE'});
});

app.post('/api/properties/:id/evidence/ingest', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id); if(!p) return res.status(404).json({error:'Property not found'});
  const b=req.body||{};
  if(isUnattestedVerifiedWrite(b.status)) return res.status(403).json({error:'VERIFIED requires a cryptographically authenticated reviewer decision.',code:'REVIEWER_ATTESTATION_REQUIRED'});
  const sourceKey=String(b.sourceKey||'').toUpperCase(); const source=getSource(sourceKey);
  if(!source) return res.status(400).json({error:'Unknown sourceKey'});
  if(!b.dimension || !b.observation) return res.status(400).json({error:'dimension and observation are required'});
  const row={ id:id('ev'), propertyId:p.id, dimension:String(b.dimension).toUpperCase(), observation:String(b.observation), source:source.name,
    sourceKey:source.key, reference:b.reference||'', observedAt:b.observedAt||new Date().toISOString(),
    status:VALID_STATUS.includes(b.status)?b.status:'NOT_CHECKED', confidence:VALID_CONFIDENCE.includes(b.confidence)?b.confidence:'UNKNOWN',
    verificationMethod:b.verificationMethod||source.accessMethod, rawEvidenceRef:b.rawEvidenceRef||'', notes:b.notes||'', createdAt:new Date().toISOString() };
  const rows=read('evidence'); rows.push(row); write('evidence',rows); audit('EVIDENCE_INGESTED',row.id,{propertyId:p.id,sourceKey:source.key,dimension:row.dimension}); res.status(201).json(row);
});

app.get('/api/properties/:id/timeline', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!p) return res.status(404).json({error:'Property not found'});
  const result=buildPropertyTimeline({property:p,evidence:read('evidence').filter(x=>x.propertyId===p.id),reports:read('reports').filter(x=>x.property?.id===p.id),audit:read('audit').filter(x=>x.entityId===p.id || x.details?.propertyId===p.id),actions:read('actions').filter(x=>x.propertyId===p.id),documents:read('documents').filter(x=>x.propertyId===p.id),gis:read('gis').filter(x=>x.propertyId===p.id)});
  write('timeline',read('timeline').filter(x=>x.propertyId!==p.id).concat({propertyId:p.id,snapshot:result,createdAt:new Date().toISOString()}));
  res.json(result);
});

app.get('/api/properties/:id/evidence-watchtower', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!p) return res.status(404).json({error:'Property not found'});
  const evidence=read('evidence').filter(x=>x.propertyId===p.id);
  const assessmentResult=assessment(p.id);
  const propertyIntel=propertyIntelligence(p.id);
  res.json(buildWatchtower({property:p,evidence,assessment:assessmentResult,propertyIntelligence:propertyIntel}));
});

app.get('/api/properties/:id/decision-reassessment', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!p) return res.status(404).json({error:'Property not found'});
  const evidence=read('evidence').filter(x=>x.propertyId===p.id); const a=assessment(p.id); const pi=propertyIntelligence(p.id);
  const wt=buildWatchtower({property:p,evidence,assessment:a,propertyIntelligence:pi});
  const si=buildScenarioIntelligence({property:p,evidence,assessment:a,propertyIntelligence:pi});
  res.json(buildDecisionReassessment({property:p,evidence,assessment:a,watchtower:wt,scenarioIntelligence:si}));
});

app.get('/api/properties/:id/action-orchestration', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!p) return res.status(404).json({error:'Property not found'});
  const evidence=read('evidence').filter(x=>x.propertyId===p.id); const a=assessment(p.id); const pi=propertyIntelligence(p.id);
  const wt=buildWatchtower({property:p,evidence,assessment:a,propertyIntelligence:pi});
  const si=buildScenarioIntelligence({property:p,evidence,assessment:a,propertyIntelligence:pi});
  const dr=buildDecisionReassessment({property:p,evidence,assessment:a,watchtower:wt,scenarioIntelligence:si});
  const result=buildActionOrchestration({property:p,watchtower:wt,decisionReassessment:dr,existingActions:read('actions').filter(x=>x.propertyId===p.id)});
  const rows=read('actions').filter(x=>x.propertyId!==p.id).concat(result.allActions); write('actions',rows);
  res.json({...result, allActions:undefined});
});

app.post('/api/properties/:id/action-orchestration/:actionId/status', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id); if(!p) return res.status(404).json({error:'Property not found'});
  const rows=read('actions'); const row=rows.find(x=>x.propertyId===p.id && x.id===req.params.actionId); if(!row) return res.status(404).json({error:'Action not found'});
  const status=String(req.body?.status||'').toUpperCase(); if(!VALID_ACTION_STATUS.includes(status)) return res.status(400).json({error:'Invalid action status'});
  row.status=status; row.updatedAt=new Date().toISOString(); if(status==='COMPLETED') row.completedAt=row.updatedAt; write('actions',rows); audit('ACTION_STATUS_UPDATED',p.id,{actionId:row.id,status}); res.json(row);
});

app.get('/api/schemes/:schemeId/evidence-graph', (req,res) => {
  const allowed = new Set(['jda-scheme-6-sanjeevni-nagar', 'jda_scheme_6_research']);
  if (!allowed.has(String(req.params.schemeId || '').toLowerCase())) {
    return res.status(404).json({ error: 'Scheme research record not found' });
  }
  const recordPath = path.join(DATA, 'jda_scheme_6_research.json');
  if (!fs.existsSync(recordPath)) return res.status(404).json({ error: 'Scheme research record not found' });
  const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
  res.json(buildSchemeEvidenceGraph(record));
});

app.get('/api/properties/:id/evidence-graph', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!p) return res.status(404).json({error:'Property not found'});
  const evidence=read('evidence').filter(x=>x.propertyId===p.id);
  res.json(buildEvidenceGraph({property:p,evidence,assessment:assessment(p.id),propertyIntelligence:propertyIntelligence(p.id)}));
});

app.get('/api/properties/:id/scenario-intelligence', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!p) return res.status(404).json({error:'Property not found'});
  const evidence=read('evidence').filter(x=>x.propertyId===p.id);
  const assessmentResult=assessment(p.id);
  const propertyIntel=propertyIntelligence(p.id);
  res.json(buildScenarioIntelligence({property:p,evidence,assessment:assessmentResult,propertyIntelligence:propertyIntel}));
});

app.get('/api/portfolio/intelligence', (req,res) => {
  const properties=read('properties');
  const evidence=read('evidence');
  const evidenceByProperty=Object.fromEntries(properties.map(p=>[p.id,evidence.filter(e=>e.propertyId===p.id)]));
  const assessments=Object.fromEntries(properties.map(p=>[p.id,assessment(p.id)]));
  res.json(buildPortfolio({properties,evidenceByProperty,assessments}));
});
app.get('/api/portfolio/compare', (req,res) => {
  const properties=read('properties'); const evidence=read('evidence');
  const evidenceByProperty=Object.fromEntries(properties.map(p=>[p.id,evidence.filter(e=>e.propertyId===p.id)]));
  const assessments=Object.fromEntries(properties.map(p=>[p.id,assessment(p.id)]));
  const portfolio=buildPortfolio({properties,evidenceByProperty,assessments});
  const ids=String(req.query.ids||'').split(',').map(x=>x.trim()).filter(Boolean);
  res.json(comparePortfolio(portfolio.portfolio.properties,ids));
});


app.get('/api/properties/:id/verification-workspace', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!p) return res.status(404).json({error:'Property not found'});
  res.json(buildWorkspace({property:p,cases:read('verification_cases').filter(x=>x.propertyId===p.id),evidence:read('evidence').filter(x=>x.propertyId===p.id)}));
});
app.post('/api/properties/:id/verification-cases', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!p) return res.status(404).json({error:'Property not found'});
  const body=req.body||{}, ev=read('evidence').filter(x=>x.propertyId===p.id);
  const ids=[...new Set(Array.isArray(body.evidenceIds)?body.evidenceIds:[])];
  if(ids.some(x=>!ev.some(e=>e.id===x))) return res.status(400).json({error:'One or more evidenceIds are not linked to this property'});
  const row=buildVerificationCase({property:p,evidenceIds:ids,sourceReference:body.sourceReference||'',createdBy:'ADMIN_API',priority:String(body.priority||'MEDIUM').toUpperCase(),reason:body.reason||'Verification requested'});
  const rows=read('verification_cases'); rows.push(row); write('verification_cases',rows); audit('VERIFICATION_CASE_CREATED',p.id,{caseId:row.caseId,evidenceIds:ids,sourceReference:row.sourceReference}); res.status(201).json(row);
});
app.post('/api/properties/:id/verification-cases/:caseId/start', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id); if(!p) return res.status(404).json({error:'Property not found'});
  const rows=read('verification_cases'); const row=rows.find(x=>x.propertyId===p.id&&x.caseId===req.params.caseId); if(!row) return res.status(404).json({error:'Verification case not found'});
  row.status='IN_REVIEW'; appendEvent(row,'CASE_REVIEW_STARTED','ADMIN_API',{}); write('verification_cases',rows); audit('VERIFICATION_CASE_STARTED',p.id,{caseId:row.caseId}); res.json(row);
});
app.post('/api/properties/:id/verification-cases/:caseId/result', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id); if(!p) return res.status(404).json({error:'Property not found'});
  const rows=read('verification_cases'); const row=rows.find(x=>x.propertyId===p.id&&x.caseId===req.params.caseId); if(!row) return res.status(404).json({error:'Verification case not found'});
  const result=String(req.body?.result||'').toUpperCase();
  if(isUnattestedVerifiedWrite(result)) return res.status(403).json({error:'VERIFIED requires a cryptographically authenticated reviewer decision.',code:'REVIEWER_ATTESTATION_REQUIRED'});
  if(!RESULTS.includes(result)) return res.status(400).json({error:'Invalid verification result'});
  const actor='ADMIN_API';
  applyResult(row,result,req.body?.notes||'',req.body?.confidenceImpact||'UNCHANGED',actor);
  const evidenceRows=read('evidence');
  const evidenceUpdate=applyEvidenceResult(evidenceRows,row,result,actor);
  write('evidence',evidenceRows);
  write('verification_cases',rows);
  audit('VERIFICATION_RESULT_RECORDED',p.id,{caseId:row.caseId,result,confidenceImpact:row.confidenceImpact,evidenceIds:evidenceUpdate.evidenceIds,evidenceUpdated:evidenceUpdate.updatedCount,reassessmentRequired:true});
  res.json({...row,evidenceUpdate});
});
app.get('/api/properties/:id/verification-cases/:caseId', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id); if(!p) return res.status(404).json({error:'Property not found'});
  const row=read('verification_cases').find(x=>x.propertyId===p.id&&x.caseId===req.params.caseId); if(!row) return res.status(404).json({error:'Verification case not found'}); res.json(row);
});

app.get('/api/properties/:id/provenance', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id);
  if(!p) return res.status(404).json({error:'Property not found'});
  const result=buildProvenance({property:p,evidence:read('evidence').filter(x=>x.propertyId===p.id),documents:read('documents').filter(x=>x.propertyId===p.id),gis:read('gis').filter(x=>x.propertyId===p.id),audit:read('audit').filter(x=>x.entityId===p.id || x.details?.propertyId===p.id),actions:read('actions').filter(x=>x.propertyId===p.id),verificationCases:read('verification_cases').filter(x=>x.propertyId===p.id)});
  write('provenance',read('provenance').filter(x=>x.propertyId!==p.id).concat({propertyId:p.id,snapshot:result,createdAt:new Date().toISOString()}));
  res.json({...result,verification:verifyProvenance(result)});
});

app.get('/api/properties/:id/snapshots', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id); if(!p) return res.status(404).json({error:'Property not found'});
  const rows=read('snapshots').filter(x=>x.propertyId===p.id).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
  res.json({propertyId:p.id,count:rows.length,snapshots:rows.map(x=>({snapshotId:x.snapshotId,createdAt:x.createdAt,reason:x.reason,source:x.source,decision:x.decision,evidenceCount:x.evidenceCount,integrityHash:x.integrityHash,schemaVersion:x.schemaVersion}))});
});
app.post('/api/properties/:id/snapshots', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id || x.propertyId===req.params.id); if(!p) return res.status(404).json({error:'Property not found'});
  const ev=read('evidence').filter(x=>x.propertyId===p.id), docs=read('documents').filter(x=>x.propertyId===p.id), gis=read('gis').filter(x=>x.propertyId===p.id);
  const a=assessment(p.id), pi=propertyIntelligence(p.id), di=buildDecisionIntelligence(p.id), wt=buildWatchtower({property:p,evidence:ev,assessment:a,propertyIntelligence:pi});
  const dr=buildDecisionReassessment({property:p,evidence:ev,assessment:a,watchtower:wt,scenarioIntelligence:buildScenarioIntelligence({property:p,evidence:ev,assessment:a,propertyIntelligence:pi})});
  const ao=buildActionOrchestration({property:p,watchtower:wt,decisionReassessment:dr,existingActions:read('actions').filter(x=>x.propertyId===p.id)});
  const tl=buildPropertyTimeline({property:p,evidence:ev,reports:read('reports').filter(x=>x.property?.id===p.id),audit:read('audit').filter(x=>x.entityId===p.id || x.details?.propertyId===p.id),actions:read('actions').filter(x=>x.propertyId===p.id),documents:docs,gis});
  const row=buildSnapshot({property:p,evidence:ev,assessment:a,decisionIntelligence:di,watchtower:wt,decisionReassessment:dr,actionOrchestration:ao,documents:docs,gis,timeline:tl,reason:req.body?.reason||'MANUAL_SNAPSHOT',source:req.body?.source||'SYSTEM'});
  const rows=read('snapshots'); rows.push(row); write('snapshots',rows); audit('PROPERTY_SNAPSHOT_CREATED',p.id,{snapshotId:row.snapshotId,reason:row.reason,integrityHash:row.integrityHash}); res.status(201).json(row);
});
app.get('/api/properties/:id/snapshots/compare', (req,res) => {
  const rows=read('snapshots').filter(x=>x.propertyId===req.params.id); const a=rows.find(x=>x.snapshotId===req.query.from), b=rows.find(x=>x.snapshotId===req.query.to);
  if(!a||!b)return res.status(400).json({error:'Valid from and to snapshot IDs are required'}); res.json(compareSnapshots(a,b));
});
app.get('/api/properties/:id/snapshots/:snapshotId', (req,res) => { const row=read('snapshots').find(x=>x.propertyId===req.params.id&&x.snapshotId===req.params.snapshotId); if(!row)return res.status(404).json({error:'Snapshot not found'}); res.json(row); });


app.get('/api/buyers', (req,res) => { if(!leadAdminAuthorized(req)) return res.status(process.env.LEAD_ADMIN_TOKEN?401:503).json({error:process.env.LEAD_ADMIN_TOKEN?'Admin authorization required.':'Lead data is disabled until LEAD_ADMIN_TOKEN is configured.'}); res.json(read('buyers')); });
app.post('/api/buyers', (req,res) => { const row=buyerProfile(req.body||{}); const rows=read('buyers'); rows.push(row); write('buyers',rows.slice(-500)); audit('BUYER_PROFILE_CREATED',row.buyerId,{purpose:row.purpose}); res.status(201).json(row); });
app.get('/api/buyers/:buyerId', (req,res) => { if(!leadAdminAuthorized(req)) return res.status(process.env.LEAD_ADMIN_TOKEN?401:503).json({error:process.env.LEAD_ADMIN_TOKEN?'Admin authorization required.':'Buyer data is disabled until LEAD_ADMIN_TOKEN is configured.'}); const row=read('buyers').find(x=>x.buyerId===req.params.buyerId); if(!row)return res.status(404).json({error:'Buyer not found'}); res.json(row); });
app.patch('/api/buyers/:buyerId', (req,res) => { const rows=read('buyers'); const row=rows.find(x=>x.buyerId===req.params.buyerId); if(!row)return res.status(404).json({error:'Buyer not found'}); Object.assign(row,buyerProfile({...row,...req.body}),{buyerId:row.buyerId,createdAt:row.createdAt,updatedAt:new Date().toISOString()}); write('buyers',rows); audit('BUYER_PROFILE_UPDATED',row.buyerId); res.json(row); });
app.post('/api/buyers/query', (req,res) => { const parsed=parseBuyerQuery(req.body?.query||''); res.json({parsed,principle:'Parsed requirements are suggestions and require user confirmation before hard filtering.'}); });
app.post('/api/buyers/:buyerId/activity', (req,res) => { const allowed=new Set(['SEARCH','VIEW','SAVE','COMPARE','ENQUIRY','CONSULTATION']); const type=String(req.body?.type||'').toUpperCase(); if(!allowed.has(type)) return res.status(400).json({error:'Invalid activity type',allowed:[...allowed]}); const buyer=read('buyers').find(x=>x.buyerId===req.params.buyerId); if(!buyer)return res.status(404).json({error:'Buyer not found'}); const row={activityId:id('activity'),buyerId:buyer.buyerId,type,propertyId:req.body?.propertyId||null,metadata:req.body?.metadata||{},createdAt:new Date().toISOString(),principle:'Activity is a signal, not proof of purchase intent.'}; const rows=read('buyer_activity'); rows.push(row); write('buyer_activity',rows.slice(-5000)); audit('BUYER_ACTIVITY_RECORDED',buyer.buyerId,{type,propertyId:row.propertyId}); res.status(201).json(row); });
app.get('/api/buyers/:buyerId/activity', (req,res) => { if(!leadAdminAuthorized(req)) return res.status(process.env.LEAD_ADMIN_TOKEN?401:503).json({error:process.env.LEAD_ADMIN_TOKEN?'Admin authorization required.':'Buyer activity is disabled until LEAD_ADMIN_TOKEN is configured.'}); const buyer=read('buyers').find(x=>x.buyerId===req.params.buyerId); if(!buyer)return res.status(404).json({error:'Buyer not found'}); res.json(read('buyer_activity').filter(x=>x.buyerId===buyer.buyerId).slice(-200)); });
app.get('/api/buyers/:buyerId/matches', (req,res) => { const b=read('buyers').find(x=>x.buyerId===req.params.buyerId); if(!b)return res.status(404).json({error:'Buyer not found'}); const matches=read('properties').filter(p=>!isDemoProperty(p)&&String(p.inventoryStatus||'ACTIVE').toUpperCase()==='ACTIVE').map(p=>{const m=matchBuyer(b,p); return m?{...m,property:p}:null}).filter(Boolean); res.json({buyerId:b.buyerId,count:matches.length,matches,noResultInsight:matches.length?null:'No property currently satisfies the available hard requirements. You can broaden location, budget, size or type.'}); });
app.get('/api/discovery', (req,res) => { const parsed=req.query.q?parseBuyerQuery(req.query.q):{}; const priorityAllowlist=new Set(['AREA','DISTANCE','CONNECTIVITY','PRICE','SAFETY','GROWTH','DOCUMENTS','INFRASTRUCTURE']); const budgetBand=['LOW','MEDIUM','HIGH'].includes(String(req.query.budgetBand||'').toUpperCase())?String(req.query.budgetBand).toUpperCase():null; const requestedPriorities=String(req.query.priorities||'').split(',').map(x=>x.trim().toUpperCase()).filter(x=>priorityAllowlist.has(x)); const b=req.query.buyerId ? read('buyers').find(x=>x.buyerId===req.query.buyerId) : buyerProfile({budgetMax:req.query.maxBudget||parsed.budgetMax,locations:req.query.location?[req.query.location]:parsed.locations,propertyTypes:req.query.type?[String(req.query.type).toUpperCase()]:parsed.propertyTypes,sizeMin:req.query.minSize||parsed.sizeMin,sizeMax:req.query.maxSize||parsed.sizeMax,purpose:req.query.purpose||parsed.purpose||'GENERAL',budgetBand,priorities:requestedPriorities}); if(!b)return res.status(404).json({error:'Buyer not found'}); const raw=read('properties').filter(p=>!isDemoProperty(p)&&String(p.inventoryStatus||'ACTIVE').toUpperCase()==='ACTIVE').map(p=>{const m=matchBuyer(b,p); return m?{...m,property:p}:null}).filter(Boolean); const requestedSort=String(req.query.sort||'relevant').toLowerCase(); const allowedSorts=new Set(['relevant','price_asc','size','updated','evidence']); const sort=allowedSorts.has(requestedSort)?requestedSort:'relevant'; const results=sortDiscovery(raw,sort); if(req.query.buyerId)audit('BUYER_SEARCH',req.query.buyerId,{sort:req.query.sort||'relevant',resultCount:results.length}); res.json({query:req.query.q||'',buyerId:req.query.buyerId||null,parsed,sort,results,noResultInsight:results.length?null:'No adequate matching inventory found with the current requirements. Consider changing only the requirement you choose to relax.'}); });
app.post('/api/matching/explain', (req,res) => { const b=buyerProfile(req.body?.buyer||{}); const ids=arr(req.body?.propertyIds); const rows=read('properties').filter(p=>ids.includes(p.id)||ids.includes(p.propertyId)); res.json({buyer:b,explanations:rows.map(p=>({propertyId:p.propertyId||p.id,explanation:matchBuyer(b,p)||{fit:'LOW_FIT',reasons:[],needsConfirmation:['HARD_FILTER']}}))}); });
app.post('/api/compare', (req,res) => { const ids=arr(req.body?.propertyIds); const rows=read('properties').filter(p=>ids.includes(p.id)||ids.includes(p.propertyId)); if(rows.length<2)return res.status(400).json({error:'At least two valid propertyIds are required'}); const out=rows.map(p=>{const ev=read('evidence').filter(e=>e.propertyId===p.id); return {propertyId:p.propertyId||p.id,name:p.name,location:p.location,type:p.propertyType||p.type||null,size:p.size||p.area||null,price:p.price??p.askingPrice??null,evidenceCount:ev.length,evidenceStatus:ev.some(e=>e.status==='CONFLICTING')?'CONFLICTING':ev.length?'AVAILABLE':'NOT_CHECKED',lastUpdated:p.updatedAt||p.createdAt||null};}); if(req.body?.buyerId){ const buyer=read('buyers').find(x=>x.buyerId===req.body.buyerId); if(buyer){ const ar=read('buyer_activity'); ar.push({activityId:id('activity'),buyerId:buyer.buyerId,type:'COMPARE',propertyId:null,metadata:{propertyIds:rows.map(x=>x.id)},createdAt:new Date().toISOString(),principle:'Activity is a signal, not proof of purchase intent.'}); write('buyer_activity',ar.slice(-5000)); audit('BUYER_ACTIVITY_RECORDED',buyer.buyerId,{type:'COMPARE',propertyCount:rows.length}); } } res.json({comparison:out,principle:'Comparison presents recorded facts and evidence coverage; it does not rank or select a winner.'}); });

// Explicit public projection: expose only fields used by the public dashboard.
function isDemoProperty(property) {
  const idValue=String(property?.id||'').toUpperCase();
  const reference=String(property?.propertyId||'').toUpperCase();
  return property?.isDemo===true || property?.recordType==='DEMO' || idValue==='PROP_DEMO_001' || reference==='PV-JBP-DEMO-001';
}
function publicPropertyView(property) {
  return { id:property.id, propertyId:property.propertyId, name:property.name, location:property.location, district:property.district || 'Jabalpur', khasra:property.khasra || '', project:property.project || '', inventoryStatus:property.inventoryStatus||'ACTIVE', recordType:property.recordType||(isDemoProperty(property)?'DEMO':'INVENTORY') };
}
app.get('/api/properties', (req, res) => res.json(read('properties').map(publicPropertyView)));
app.post('/api/properties', (req, res) => {
  const body = req.body || {};
  const name=String(body.name||'').trim(), location=String(body.location||'').trim();
  if (!name || !location) return res.status(400).json({ error: 'name and location are required' });
  const propertyType=String(body.propertyType||body.type||'').trim().toUpperCase();
  const validTypes=new Set(['PLOT','HOUSE','DUPLEX','FARMLAND','FLAT','COMMERCIAL']);
  if(propertyType&&!validTypes.has(propertyType)) return res.status(400).json({error:'propertyType must be one of PLOT, HOUSE, DUPLEX, FARMLAND, FLAT, COMMERCIAL'});
  const numberField=(value,label)=>{ if(value===undefined||value===null||value==='')return {value:null}; const parsed=Number(value); return Number.isFinite(parsed)&&parsed>=0?{value:parsed}:{error:label+' must be a non-negative number'}; };
  const price=numberField(body.price??body.askingPrice,'price'); if(price.error)return res.status(400).json({error:price.error});
  const size=numberField(body.size??body.area,'size'); if(size.error)return res.status(400).json({error:size.error});
  const purpose=String(body.purpose||'').trim().toUpperCase();
  const validPurposes=new Set(['SELF_USE','INVESTMENT','COMMERCIAL','FARMHOUSE','GENERAL']);
  if(purpose&&!validPurposes.has(purpose))return res.status(400).json({error:'purpose must be one of SELF_USE, INVESTMENT, COMMERCIAL, FARMHOUSE, GENERAL'});
  const rows=read('properties');
  const norm=value=>String(value||'').trim().toLowerCase().replace(/\s+/g,' ');
  const khasra=String(body.khasra||'').trim();
  const duplicate=rows.find(p=>norm(p.name)===norm(name)&&norm(p.location)===norm(location)&&norm(p.khasra)===norm(khasra));
  if(duplicate)return res.status(409).json({error:'A property with the same name, location and khasra already exists',existingPropertyId:duplicate.propertyId||duplicate.id});
  let coordinates=null;
  if(body.coordinates!=null){
    const lat=Number(body.coordinates.lat),lng=Number(body.coordinates.lng);
    if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat < -90||lat > 90||lng < -180||lng > 180) return res.status(400).json({error:'coordinates must contain valid latitude and longitude'});
    coordinates={lat,lng};
  }
  const row = { id: id('prop'), propertyId: `PV-${Date.now()}-${Math.random().toString(36).slice(2,6)}`, name, location, district: String(body.district||'Jabalpur').trim(), tehsil: String(body.tehsil||'').trim(), khasra, coordinates, project: String(body.project||'').trim(), developer: String(body.developer||'').trim(), ...(propertyType?{propertyType}:{}), ...(price.value!==null?{price:price.value}:{}), ...(size.value!==null?{size:size.value}:{}), ...(purpose?{purpose}:{}), inventoryStatus:'ACTIVE', recordType:'INVENTORY', createdAt: new Date().toISOString() };
  rows.push(row); write('properties', rows); audit('PROPERTY_CREATED', row.id, { propertyId: row.propertyId }); res.status(201).json(row);
});
app.patch('/api/properties/:id', (req,res) => {
  const body=req.body||{};
  const allowed=new Set(['name','location','district','tehsil','khasra','project','developer','propertyType','type','price','askingPrice','size','area','purpose','coordinates']);
  const unknown=Object.keys(body).filter(key=>!allowed.has(key));
  if(unknown.length) return res.status(400).json({error:'Unsupported property fields',fields:unknown});
  if(!Object.keys(body).length) return res.status(400).json({error:'At least one property field is required'});
  const rows=read('properties');
  const index=rows.findIndex(p=>p.id===req.params.id||p.propertyId===req.params.id);
  if(index<0) return res.status(404).json({error:'Property not found'});
  const current=rows[index], updated={...current};
  const textFields=['name','location','district','tehsil','khasra','project','developer'];
  for(const key of textFields){
    if(Object.prototype.hasOwnProperty.call(body,key)){
      const value=String(body[key]??'').trim();
      if(['name','location'].includes(key)&&!value) return res.status(400).json({error:key+' cannot be empty'});
      updated[key]=value;
    }
  }
  if(Object.prototype.hasOwnProperty.call(body,'propertyType')||Object.prototype.hasOwnProperty.call(body,'type')){
    const type=String(body.propertyType??body.type??'').trim().toUpperCase();
    if(!['PLOT','HOUSE','DUPLEX','FARMLAND','FLAT','COMMERCIAL'].includes(type)) return res.status(400).json({error:'propertyType must be one of PLOT, HOUSE, DUPLEX, FARMLAND, FLAT, COMMERCIAL'});
    updated.propertyType=type;
    delete updated.type;
  }
  const numeric=(value,label)=>{if(value===null||value==='')return {value:null};const parsed=Number(value);return Number.isFinite(parsed)&&parsed>=0?{value:parsed}:{error:label+' must be a non-negative number'};};
  if(Object.prototype.hasOwnProperty.call(body,'price')||Object.prototype.hasOwnProperty.call(body,'askingPrice')){
    const result=numeric(body.price??body.askingPrice,'price');if(result.error)return res.status(400).json({error:result.error});
    if(result.value===null){delete updated.price;delete updated.askingPrice;}else{updated.price=result.value;delete updated.askingPrice;}
  }
  if(Object.prototype.hasOwnProperty.call(body,'size')||Object.prototype.hasOwnProperty.call(body,'area')){
    const result=numeric(body.size??body.area,'size');if(result.error)return res.status(400).json({error:result.error});
    if(result.value===null){delete updated.size;delete updated.area;}else{updated.size=result.value;delete updated.area;}
  }
  if(Object.prototype.hasOwnProperty.call(body,'purpose')){
    const purpose=String(body.purpose??'').trim().toUpperCase();
    if(purpose&&!['SELF_USE','INVESTMENT','COMMERCIAL','FARMHOUSE','GENERAL'].includes(purpose)) return res.status(400).json({error:'purpose is not supported'});
    if(purpose)updated.purpose=purpose;else delete updated.purpose;
  }
  if(Object.prototype.hasOwnProperty.call(body,'coordinates')){
    if(body.coordinates===null) updated.coordinates=null;
    else{
      const lat=Number(body.coordinates?.lat),lng=Number(body.coordinates?.lng);
      if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat < -90||lat > 90||lng < -180||lng > 180) return res.status(400).json({error:'coordinates must contain valid latitude and longitude'});
      updated.coordinates={lat,lng};
    }
  }
  const norm=value=>String(value||'').trim().toLowerCase().replace(/\s+/g,' ');
  const duplicate=rows.find((p,i)=>i!==index&&norm(p.name)===norm(updated.name)&&norm(p.location)===norm(updated.location)&&norm(p.khasra)===norm(updated.khasra));
  if(duplicate)return res.status(409).json({error:'A property with the same name, location and khasra already exists',existingPropertyId:duplicate.propertyId||duplicate.id});
  updated.updatedAt=new Date().toISOString();
  rows[index]=updated;
  write('properties',rows);
  audit('PROPERTY_UPDATED',updated.id,{changedFields:Object.keys(body).filter(key=>allowed.has(key))});
  res.json({property:publicPropertyView(updated),updatedAt:updated.updatedAt});
});
app.patch('/api/properties/:id/status', (req,res) => {
  const requested=String(req.body?.status||'').trim().toUpperCase();
  if(!['ACTIVE','INACTIVE'].includes(requested)) return res.status(400).json({error:'status must be ACTIVE or INACTIVE'});
  const rows=read('properties');
  const index=rows.findIndex(p=>p.id===req.params.id||p.propertyId===req.params.id);
  if(index<0) return res.status(404).json({error:'Property not found'});
  rows[index]={...rows[index],inventoryStatus:requested,updatedAt:new Date().toISOString()};
  write('properties',rows);
  audit('PROPERTY_INVENTORY_STATUS_CHANGED',rows[index].id,{status:requested});
  res.json({propertyId:rows[index].propertyId||rows[index].id,inventoryStatus:requested});
});
app.get('/api/properties/:id/manage', (req,res) => { const row=read('properties').find(p=>p.id===req.params.id||p.propertyId===req.params.id); if(!row)return res.status(404).json({error:'Property not found'}); res.json(row); });
app.get('/api/properties/:id', (req, res) => {
  const row = read('properties').find(p => p.id === req.params.id || p.propertyId === req.params.id);
  if (!row) return res.status(404).json({ error: 'Property not found' });
  res.json(publicPropertyView(row));
});
app.get('/api/properties/:id/evidence', (req, res) => res.json(read('evidence').filter(e => e.propertyId === req.params.id)));
app.get('/api/properties/:id/intelligence', (req,res) => { const r=propertyIntelligence(req.params.id); if(!r) return res.status(404).json({error:'Property not found'}); res.json(r); });
app.get('/api/properties/:id/decision-intelligence', (req,res) => { const r=buildDecisionIntelligence(req.params.id); if(!r) return res.status(404).json({error:'Property not found'}); res.json(r); });
app.get('/api/properties/:id/transaction-readiness', (req,res) => {
  const p = read('properties').find(x => x.id === req.params.id || x.propertyId === req.params.id);
  if (!p) return res.status(404).json({error:'Property not found'});
  const evidence = read('evidence').filter(e => e.propertyId === p.id);
  const documents = read('documents').filter(d => d.propertyId === p.id);
  const gis = read('gis').filter(g => g.propertyId === p.id);
  const di = buildDecisionIntelligence(p.id);
  const ba = buyerDecisionAssistant({property:p,buyer:{},evidence,decisionIntelligence:di});
  res.json(buildTransactionReadiness({property:p,evidence,documents,gis,buyerAssistant:ba,decisionIntelligence:di}));
});

app.post('/api/properties/:id/buyer-assistant', (req,res) => {
  const p = read('properties').find(x => x.id === req.params.id || x.propertyId === req.params.id);
  if (!p) return res.status(404).json({error:'Property not found'});
  const b = req.body || {};
  let buyer = {
    name: b.name || '', purpose: b.purpose || '', budget: b.budget ?? null,
    areas: Array.isArray(b.areas) ? b.areas : [], riskPreference: b.riskPreference || '',
    timeline: b.timeline || '', financing: b.financing || ''
  };
  if (b.userId) {
    const u = read('users').find(x => x.id === b.userId);
    if (!u) return res.status(404).json({error:'User not found'});
    buyer = {...u, ...buyer, purpose: b.purpose || u.purpose, budget: b.budget ?? u.budget, areas: Array.isArray(b.areas) ? b.areas : (u.areas || []), riskPreference: b.riskPreference || u.riskPreference};
  }
  const evidence = read('evidence').filter(e => e.propertyId === p.id);
  const decisionIntel = buildDecisionIntelligence(p.id);
  const result = buyerDecisionAssistant({property:p,buyer,evidence,decisionIntelligence:decisionIntel});
  audit('BUYER_DECISION_ASSISTANT_RUN', p.id, {purpose:result.buyerProfile.purpose, userId:b.userId || null});
  res.json(result);
});

app.post('/api/properties/:id/transaction-readiness', (req,res) => {
  const p = read('properties').find(x => x.id === req.params.id || x.propertyId === req.params.id);
  if (!p) return res.status(404).json({error:'Property not found'});
  const b = req.body || {};
  const evidence = read('evidence').filter(e => e.propertyId === p.id);
  const documents = read('documents').filter(d => d.propertyId === p.id);
  const gis = read('gis').filter(g => g.propertyId === p.id);
  const di = buildDecisionIntelligence(p.id);
  const ba = buyerDecisionAssistant({property:p,buyer:b,evidence,decisionIntelligence:di});
  const result = buildTransactionReadiness({property:p,evidence,documents,gis,buyerAssistant:ba,decisionIntelligence:di});
  audit('TRANSACTION_READINESS_RUN', p.id, {purpose:ba.buyerProfile.purpose, blockerCount:result.readiness.blockerCount});
  res.json(result);
});

app.get('/api/properties/:id/evidence/intelligence', (req,res) => {
  if(!read('properties').some(p=>p.id===req.params.id || p.propertyId===req.params.id)) return res.status(404).json({error:'Property not found'});
  res.json(evidenceIntelligence(req.params.id));
});
app.get('/api/properties/:id/evidence/conflicts', (req,res) => {
  if(!read('properties').some(p=>p.id===req.params.id || p.propertyId===req.params.id)) return res.status(404).json({error:'Property not found'});
  res.json(crossCheckEvidence(req.params.id));
});

app.post('/api/properties/:id/evidence', (req, res) => {
  const props = read('properties');
  if (!props.some(p => p.id === req.params.id)) return res.status(404).json({ error: 'Property not found' });
  const b = req.body || {};
  if (!b.dimension || !b.observation || !b.source) return res.status(400).json({ error: 'dimension, observation and source are required' });
  if (isUnattestedVerifiedWrite(b.status)) return res.status(403).json({ error: 'VERIFIED requires a cryptographically authenticated reviewer decision.', code: 'REVIEWER_ATTESTATION_REQUIRED' });
  const status = VALID_STATUS.includes(b.status) ? b.status : 'NOT_CHECKED';
  const confidence = VALID_CONFIDENCE.includes(b.confidence) ? b.confidence : 'UNKNOWN';
  const closureStage = String(b.closureStage || '').toUpperCase();
  const validClosureStages = ['LOAN_REPAYMENT','RECONVEYANCE','LENDER_TRANSMISSION','REGISTRATION_FILING'];
  if (closureStage && (String(b.dimension).toUpperCase() !== 'MORTGAGE_CLOSURE' || !validClosureStages.includes(closureStage))) return res.status(400).json({ error: 'Invalid mortgage closure stage' });
  const documentDate = String(b.documentDate || '').trim();
  if (documentDate && !/^\d{4}-\d{2}-\d{2}$/.test(documentDate)) return res.status(400).json({ error: 'documentDate must use YYYY-MM-DD format' });
  const row = { id: id('ev'), propertyId: req.params.id, dimension: String(b.dimension).toUpperCase(), observation: String(b.observation), source: String(b.source), reference: b.reference || '', observedAt: b.observedAt || new Date().toISOString(), status, confidence, notes: b.notes || '', ...(closureStage ? { closureStage } : {}), ...(documentDate ? { documentDate } : {}), createdAt: new Date().toISOString() };
  const rows = read('evidence'); rows.push(row); write('evidence', rows); audit('EVIDENCE_ADDED', row.id, { propertyId: req.params.id, dimension: row.dimension, status }); res.status(201).json(row);
});
app.post('/api/properties/:id/verify', (req, res) => {
  const rows = read('evidence');
  const matches = rows.filter(e => e.propertyId === req.params.id);
  if (!matches.length) return res.status(400).json({ error: 'No evidence exists for this property' });
  const result = { checkedAt: new Date().toISOString(), evidenceCount: matches.length, status: matches.some(e => e.status === 'CONFLICTING') ? 'CONFLICTING' : matches.some(e => e.status === 'UNRESOLVED') ? 'UNRESOLVED' : matches.some(e => e.status === 'PARTIALLY_VERIFIED') ? 'PARTIALLY_VERIFIED' : matches.every(e => e.status === 'VERIFIED') ? 'VERIFIED' : 'NOT_CHECKED' };
  audit('PROPERTY_VERIFICATION_CHECKED', req.params.id, result); res.json(result);
});
app.get('/api/properties/:id/assessment', (req, res) => { const a = assessment(req.params.id); if (!a) return res.status(404).json({ error: 'Property not found' }); res.json(a); });

app.get('/api/properties/:id/documents', (req,res) => res.json(read('documents').filter(d => d.propertyId === req.params.id)));
app.post('/api/properties/:id/documents', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id); if(!p) return res.status(404).json({error:'Property not found'});
  const b=req.body||{}, name=String(b.name||'').trim(), documentText=String(b.text||'').trim();
  if(!name||!documentText) return res.status(400).json({error:'name and text are required'});
  if(name.length>200||documentText.length>200000) return res.status(400).json({error:'Document name must be at most 200 characters and text at most 200000 characters'});
  const source=String(b.source||'USER_PROVIDED').trim(),reference=String(b.reference||'').trim();
  if(source.length>300||reference.length>500) return res.status(400).json({error:'Source must be at most 300 characters and reference at most 500 characters'});
  const type=String(b.type||'OTHER').toUpperCase();
  if(!DOC_TYPES.includes(type)) return res.status(400).json({error:'Unsupported document type'});
  const row={id:id('doc'),propertyId:p.id,name,type,text:documentText,source,reference,clauses:detectClauses(documentText),status:'REVIEW_REQUIRED',createdAt:new Date().toISOString()};
  const rows=read('documents'); rows.push(row); write('documents',rows); audit('DOCUMENT_ANALYZED',row.id,{propertyId:p.id,clauseCount:row.clauses.length,type:row.type}); res.status(201).json(row);
});

app.get('/api/properties/:id/gis', (req,res) => res.json(read('gis').filter(g => g.propertyId === req.params.id)));
app.post('/api/properties/:id/gis', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id); if(!p) return res.status(404).json({error:'Property not found'});
  const b=req.body||{}; if(!b.layer || !b.observation) return res.status(400).json({error:'layer and observation are required'});
  const row={id:id('gis'),propertyId:p.id,layer:String(b.layer).toUpperCase(),observation:String(b.observation),source:b.source||'',reference:b.reference||'',observedAt:b.observedAt||new Date().toISOString(),confidence:VALID_CONFIDENCE.includes(b.confidence)?b.confidence:'UNKNOWN',coordinates:b.coordinates||null,distanceKm:b.coordinates&&p.coordinates?haversineKm(p.coordinates,b.coordinates):null,createdAt:new Date().toISOString()};
  const rows=read('gis'); rows.push(row); write('gis',rows); audit('GIS_EVIDENCE_ADDED',row.id,{propertyId:p.id,layer:row.layer}); res.status(201).json(row);
});

app.post('/api/properties/:id/gis/distance', (req,res) => {
  const p=read('properties').find(x=>x.id===req.params.id); if(!p) return res.status(404).json({error:'Property not found'});
  const b=req.body||{}; if(!b.coordinates || p.coordinates==null) return res.status(400).json({error:'Property and target coordinates are required'});
  const distanceKm=haversineKm(p.coordinates,b.coordinates);
  res.json({ provider:'PROPVEDA_GEOMETRY_ADAPTER', authoritative:false, calculation:'HAVERSINE', distanceKm, target:b.label||null,
    note:'Distance is a geometric calculation from supplied coordinates; it is not authoritative land-boundary, road-network, zoning, or ownership evidence.' });
});

app.get('/api/properties/:id/report', (req,res) => { const r=report(req.params.id); if(!r) return res.status(404).json({error:'Property not found'}); res.json(r); });

app.get('/api/properties/:id/audit', (req, res) => res.json(read('audit').filter(a => a.entityId === req.params.id || a.details?.propertyId === req.params.id)));

// CRM + consent layer: stores only user-provided contact data and explicit consent.
function crmEvent(type, entityId, payload = {}) {
  const rows = read('crm_events');
  rows.push({ id:id('crm'), type, entityId, payload, createdAt:new Date().toISOString() });
  write('crm_events', rows.slice(-1000));
}

app.get('/api/crm/users', (req,res) => { if(!leadAdminAuthorized(req)) return res.status(process.env.LEAD_ADMIN_TOKEN?401:503).json({error:process.env.LEAD_ADMIN_TOKEN?'Admin authorization required.':'CRM contacts are disabled until LEAD_ADMIN_TOKEN is configured.'}); res.json(read('users')); });
app.post('/api/crm/users', (req,res) => {
  const b=req.body||{};
  if(!b.name || !b.contact) return res.status(400).json({error:'name and contact are required'});
  const contact=String(b.contact).trim();
  const rows=read('users');
  const existing=rows.find(u=>u.contact===contact);
  if(existing){ existing.name=String(b.name).trim(); existing.updatedAt=new Date().toISOString(); write('users',rows); crmEvent('CONTACT_UPDATED',existing.id,{contact:existing.contact}); return res.json(existing); }
  const row={id:id('usr'),name:String(b.name).trim(),contact,email:b.email||'',purpose:b.purpose||'',budget:b.budget||null,areas:Array.isArray(b.areas)?b.areas:[],riskPreference:b.riskPreference||'',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
  rows.push(row); write('users',rows); crmEvent('CONTACT_CREATED',row.id,{contact:row.contact}); audit('CRM_CONTACT_CREATED',row.id); res.status(201).json(row);
});

app.post('/api/crm/users/:userId/interests', (req,res) => {
  const user=read('users').find(u=>u.id===req.params.userId); if(!user) return res.status(404).json({error:'User not found'});
  const b=req.body||{}; if(!b.propertyId) return res.status(400).json({error:'propertyId is required'});
  const p=read('properties').find(x=>x.id===b.propertyId || x.propertyId===b.propertyId); if(!p) return res.status(404).json({error:'Property not found'});
  const row={id:id('interest'),userId:user.id,propertyId:p.id,interest:b.interest||'VIEWED',notes:b.notes||'',createdAt:new Date().toISOString()};
  const rows=read('user_property_interest'); rows.push(row); write('user_property_interest',rows); crmEvent('PROPERTY_INTEREST',user.id,{propertyId:p.id,interest:row.interest}); res.status(201).json(row);
});

app.get('/api/crm/users/:userId/interests', (req,res) => res.json(read('user_property_interest').filter(x=>x.userId===req.params.userId)));

app.post('/api/consents', (req,res) => {
  const b=req.body||{}; if(!b.userId || !b.purpose || b.granted !== true) return res.status(400).json({error:'userId, purpose and granted=true are required'});
  if(!read('users').some(u=>u.id===b.userId)) return res.status(404).json({error:'User not found'});
  const row={id:id('consent'),userId:b.userId,purpose:String(b.purpose),granted:true,channel:b.channel||'WEB',policyVersion:b.policyVersion||'1.0',grantedAt:new Date().toISOString(),withdrawnAt:null};
  const rows=read('consents'); rows.push(row); write('consents',rows); crmEvent('CONSENT_GRANTED',row.userId,{purpose:row.purpose,channel:row.channel}); audit('CONSENT_GRANTED',row.userId,{purpose:row.purpose}); res.status(201).json(row);
});
app.post('/api/consents/:id/withdraw', (req,res) => {
  const rows=read('consents'); const row=rows.find(x=>x.id===req.params.id); if(!row) return res.status(404).json({error:'Consent not found'});
  row.withdrawnAt=new Date().toISOString(); write('consents',rows); crmEvent('CONSENT_WITHDRAWN',row.userId,{consentId:row.id,purpose:row.purpose}); audit('CONSENT_WITHDRAWN',row.userId,{consentId:row.id}); res.json(row);
});

app.post('/api/properties/:id/report/save', (req,res) => {
  const r=report(req.params.id); if(!r) return res.status(404).json({error:'Property not found'});
  const prior=read('reports').filter(x=>x.property?.id===req.params.id); const row={...r,version:prior.length+1,status:'GENERATED',delivery:'IN_APP',createdAt:new Date().toISOString()};
  const rows=read('reports'); rows.push(row); write('reports',rows); audit('REPORT_GENERATED',req.params.id,{reportId:row.reportId}); crmEvent('REPORT_GENERATED',req.params.id,{reportId:row.reportId}); res.status(201).json(row);
});
app.get('/api/reports/:reportId', (req,res) => { const row=read('reports').find(x=>x.reportId===req.params.reportId || x.id===req.params.reportId); if(!row) return res.status(404).json({error:'Report not found'}); res.json(row); });

app.post('/api/consultations', (req,res) => {
  const b=req.body||{}; if(!b.userId || !b.propertyId) return res.status(400).json({error:'userId and propertyId are required'});
  if(!read('users').some(u=>u.id===b.userId)) return res.status(404).json({error:'User not found'});
  if(!read('properties').some(p=>p.id===b.propertyId)) return res.status(404).json({error:'Property not found'});
  const row={id:id('consult'),userId:b.userId,propertyId:b.propertyId,mode:b.mode||'CALLBACK',message:b.message||'',status:'REQUESTED',createdAt:new Date().toISOString()};
  const rows=read('consultations'); rows.push(row); write('consultations',rows); crmEvent('CONSULTATION_REQUESTED',row.id,{userId:row.userId,propertyId:row.propertyId}); audit('CONSULTATION_REQUESTED',row.id,{userId:row.userId,propertyId:row.propertyId}); res.status(201).json(row);
});
app.get('/api/consultations', (req,res) => { if(!leadAdminAuthorized(req)) return res.status(process.env.LEAD_ADMIN_TOKEN?401:503).json({error:process.env.LEAD_ADMIN_TOKEN?'Admin authorization required.':'Consultation data is disabled until LEAD_ADMIN_TOKEN is configured.'}); res.json(read('consultations')); });
app.get('/api/automation/queue', (req,res) => {
  const reports=read('reports').filter(x=>x.status==='GENERATED').map(x=>({type:'REPORT_READY',id:x.reportId,propertyId:x.property.id,channel:x.delivery}));
  const consults=read('consultations').filter(x=>x.status==='REQUESTED').map(x=>({type:'CONSULTATION_FOLLOW_UP',id:x.id,propertyId:x.propertyId,userId:x.userId}));
  res.json({generatedAt:new Date().toISOString(),items:[...reports,...consults]});
});
app.get('/api/crm/events', (req,res) => { if(!leadAdminAuthorized(req)) return res.status(process.env.LEAD_ADMIN_TOKEN?401:503).json({error:process.env.LEAD_ADMIN_TOKEN?'Admin authorization required.':'CRM events are disabled until LEAD_ADMIN_TOKEN is configured.'}); res.json(read('crm_events').slice(-200).reverse()); });



// Public buyer lead intake. Contact details are accepted only with explicit callback consent.
const leadRateBuckets = new Map();
function leadAdminAuthorized(req) {
  const expectedValue = String(process.env.LEAD_ADMIN_TOKEN || '').trim();
  const authorization = String(req.get('authorization') || '').trim();
  const hasBearerPrefix = /^Bearer\s+/i.test(authorization);
  const suppliedValue = (hasBearerPrefix ? authorization.replace(/^Bearer\s+/i, '') : authorization).trim();
  const expected = Buffer.from(expectedValue, 'utf8');
  const supplied = Buffer.from(suppliedValue, 'utf8');
  return Boolean(expected.length && hasBearerPrefix && supplied.length === expected.length &&
    require('crypto').timingSafeEqual(supplied, expected));
}
function leadAuthDiagnostics(req) {
  const authorization = String(req.get('authorization') || '').trim();
  return {
    tokenConfigured: Boolean(String(process.env.LEAD_ADMIN_TOKEN || '').trim()),
    authorizationHeaderReceived: Boolean(authorization),
    bearerPrefixReceived: /^Bearer\s+/i.test(authorization)
  };
}
function cleanLeadText(value, max=120) { return String(value || '').trim().replace(/\s+/g, ' ').slice(0, max); }
function leadQualification(b) {
  const timeline = String(b.timeline || '').toUpperCase();
  const visit = String(b.siteVisit || '').toUpperCase();
  if (['WITHIN_7_DAYS','WITHIN_30_DAYS'].includes(timeline) && visit === 'YES') return 'HOT';
  if (['WITHIN_7_DAYS','WITHIN_30_DAYS','WITHIN_3_MONTHS'].includes(timeline) || visit === 'AFTER_CALL') return 'WARM';
  return 'NURTURE';
}
async function notifyLeadOnWhatsApp(lead) {
  const required = ['WHATSAPP_ACCESS_TOKEN','WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_ADMIN_PHONE','WHATSAPP_TEMPLATE_NAME','WHATSAPP_API_VERSION'];
  if (required.some(k => !String(process.env[k] || '').trim())) return { status:'NOT_CONFIGURED', sentAt:null };
  const recipient = String(process.env.WHATSAPP_ADMIN_PHONE).replace(/\D/g,'');
  if (!/^\d{10,15}$/.test(recipient)) return { status:'CONFIG_ERROR', sentAt:null, errorCode:'INVALID_ADMIN_PHONE' };
  const url = 'https://graph.facebook.com/' + process.env.WHATSAPP_API_VERSION + '/' + process.env.WHATSAPP_PHONE_NUMBER_ID + '/messages';
  const params = [
    lead.name, lead.phone, 'INR ' + Number(lead.budgetMax).toLocaleString('en-IN'),
    lead.purpose, lead.location, lead.timeline, lead.siteVisit
  ].map(value => ({ type:'text', text:String(value || '-').slice(0,250) }));
  try {
    const response = await fetch(url, {
      method:'POST',
      headers:{ 'Authorization':'Bearer ' + process.env.WHATSAPP_ACCESS_TOKEN, 'Content-Type':'application/json' },
      body:JSON.stringify({
        messaging_product:'whatsapp', to:recipient, type:'template',
        template:{ name:process.env.WHATSAPP_TEMPLATE_NAME, language:{ code:process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US' }, components:[{type:'body',parameters:params}] }
      }),
      signal:AbortSignal.timeout(8000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return { status:'FAILED', sentAt:null, errorCode:String(payload?.error?.code || response.status).slice(0,40) };
    return { status:'SENT', sentAt:new Date().toISOString(), messageId:payload?.messages?.[0]?.id || null };
  } catch (error) {
    return { status:'FAILED', sentAt:null, errorCode:error?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR' };
  }
}
async function withdrawWhatsAppConsent(intake) {
  const consents = read('consents');
  const row = consents.find(x => x.channel === 'WHATSAPP' && x.evidence?.senderId === intake.senderId && x.granted === true && !x.withdrawnAt);
  if (!row) return null;
  row.withdrawnAt = new Date().toISOString();
  write('consents', consents);
  crmEvent('CONSENT_WITHDRAWN', row.userId, { consentId: row.id, purpose: row.purpose, channel: 'WHATSAPP' });
  audit('WHATSAPP_CONSENT_WITHDRAWN', row.userId, { consentId: row.id });
  return row;
}

async function createWhatsAppLeadFromIntake(intake) {
  if (!intake || intake.state !== 'COMPLETED' || !intake.consentGrantedAt || !intake.name || !intake.budgetMax || !intake.location) {
    throw new Error('WhatsApp intake is incomplete or consent is missing.');
  }
  const existingLead = await getLead(intake.leadId);
  if (existingLead) return existingLead;
  const digits = String(intake.senderId || '').replace(/\D/g, '');
  const phone = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (!/^\d{10}$/.test(phone)) throw new Error('WhatsApp sender is not a valid 10-digit Indian mobile number.');
  const createdAt = intake.consentGrantedAt;
  const users = read('users');
  let user = users.find(x => String(x.contact || '').replace(/\D/g, '').slice(-10) === phone);
  if (user) {
    user.name = intake.name; user.purpose = intake.purpose; user.budget = intake.budgetMax;
    user.areas = [intake.location]; user.updatedAt = new Date().toISOString();
  } else {
    user = { id: id('usr'), name: intake.name, contact: phone, email: '', purpose: intake.purpose, budget: intake.budgetMax, areas: [intake.location], riskPreference: 'UNKNOWN', createdAt, updatedAt: new Date().toISOString() };
    users.push(user);
  }
  write('users', users);
  const buyer = buyerProfile({ name: intake.name, budgetMax: intake.budgetMax, locations: [intake.location], propertyTypes: intake.propertyTypes || ['PLOT'], purpose: intake.purpose, timeline: intake.timeline, priorities: [] });
  buyer.source = 'WHATSAPP_CONSENT_INTAKE';
  const buyers = read('buyers'); buyers.push(buyer); write('buyers', buyers.slice(-500));
  const consent = { id: id('consent'), userId: user.id, purpose: 'PROPERTY_MATCHING_AND_CALLBACK', granted: true, channel: 'WHATSAPP', policyVersion: '1.0', grantedAt: intake.consentGrantedAt, withdrawnAt: null, evidence: { senderId: intake.senderId, consentReply: intake.consentText || 'YES' } };
  const consents = read('consents'); consents.push(consent); write('consents', consents);
  const qualification = leadQualification({ timeline: intake.timeline, siteVisit: intake.siteVisit });
  const lead = {
    leadId: intake.leadId, crmUserId: user.id, buyerId: buyer.buyerId, name: intake.name, phone, email: '',
    budgetMax: Number(intake.budgetMax), purpose: intake.purpose, location: intake.location,
    preferredProject: intake.preferredProject || 'NOT_SURE', propertyTypes: intake.propertyTypes || ['PLOT'],
    timeline: intake.timeline, siteVisit: intake.siteVisit, priorities: [], consentId: consent.id,
    consentGrantedAt: intake.consentGrantedAt, qualification,
    qualificationNote: 'Details provided through WhatsApp after explicit callback consent; verify by phone.',
    source: 'PROPVEDA_WHATSAPP', status: 'NEW', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    whatsappNotification: { status: 'NOT_REQUIRED', sentAt: null }
  };
  await persistLead(lead);
  crmEvent('QUALIFIED_BUYER_LEAD_RECEIVED', lead.leadId, { crmUserId: user.id, buyerId: buyer.buyerId, qualification, preferredProject: lead.preferredProject, source: lead.source });
  audit('WHATSAPP_BUYER_LEAD_RECEIVED', lead.leadId, { crmUserId: user.id, buyerId: buyer.buyerId, qualification, consentId: consent.id });
  return lead;
}
app.get('/api/lead-capture/status', (req,res) => res.json({
  publicIntake:true,
  crmStorage:'JSON_MVP',
  whatsappNotifications:['WHATSAPP_ACCESS_TOKEN','WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_ADMIN_PHONE','WHATSAPP_TEMPLATE_NAME','WHATSAPP_API_VERSION'].every(k=>Boolean(String(process.env[k]||'').trim()))?'CONFIGURED':'NOT_CONFIGURED',
  protectedInbox:Boolean(process.env.LEAD_ADMIN_TOKEN),
  note:'WhatsApp delivery requires a valid Meta WhatsApp Cloud API setup and an approved template with seven body parameters.'
}));
app.post('/api/public/buyer-leads', async (req,res) => {
  const b=req.body||{};
  if (String(b.website||'').trim()) return res.status(202).json({accepted:true,message:'Thank you. Your request has been received.'});
  const ip=String(req.ip||req.socket.remoteAddress||'unknown').slice(0,120);
  const now=Date.now();
  // Bound the in-memory limiter so arbitrary source IPs cannot grow this map forever.
  if (leadRateBuckets.size > 5000) {
    for (const [key, timestamps] of leadRateBuckets) {
      const active = timestamps.filter(t => now - t < 60*60*1000);
      if (active.length) leadRateBuckets.set(key, active);
      else leadRateBuckets.delete(key);
      if (leadRateBuckets.size <= 4000) break;
    }
  }
  if (!leadRateBuckets.has(ip) && leadRateBuckets.size >= 6000) return res.status(429).json({error:'Too many submissions. Please try again later.'});
  const prior=(leadRateBuckets.get(ip)||[]).filter(t=>now-t<60*60*1000);
  if(prior.length>=8) return res.status(429).json({error:'Too many submissions. Please try again later.'});
  prior.push(now); leadRateBuckets.set(ip,prior);
  const name=cleanLeadText(b.name,80);
  const digits=String(b.phone||'').replace(/\D/g,'');
  const phone=digits.length===12&&digits.startsWith('91')?digits.slice(2):digits;
  const email=cleanLeadText(b.email,120);
  const budgetMax=Number(String(b.budgetMax||'').replace(/[, ]/g,''));
  const purpose=String(b.purpose||'').toUpperCase();
  const propertyTypes=Array.isArray(b.propertyTypes)?[...new Set(b.propertyTypes.map(x=>String(x).toUpperCase()).filter(x=>['PLOT','HOUSE','DUPLEX','FARMLAND','FLAT','COMMERCIAL'].includes(x)))]:[];
  const location=cleanLeadText(b.location,100);
  const preferredProject=String(b.preferredProject||'NOT_SPECIFIED').trim().toUpperCase();
  const timeline=String(b.timeline||'').toUpperCase();
  const siteVisit=String(b.siteVisit||'').toUpperCase();
  if(name.length<2) return res.status(400).json({error:'Please enter your name.'});
  if(!/^\d{10}$/.test(phone)) return res.status(400).json({error:'Please enter a valid 10-digit Indian mobile number.'});
  if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:'Please enter a valid email address or leave it blank.'});
  if(!Number.isFinite(budgetMax)||budgetMax<100000||budgetMax>1000000000) return res.status(400).json({error:'Please enter a realistic maximum budget in rupees.'});
  if(!['SELF_USE','INVESTMENT','COMMERCIAL','FARMHOUSE','GENERAL'].includes(purpose)) return res.status(400).json({error:'Please select your purchase purpose.'});
  if(!location) return res.status(400).json({error:'Please enter a preferred location.'});
  if(!['BARELA','KATANGI','BOTH','NOT_SURE','NOT_SPECIFIED'].includes(preferredProject)) return res.status(400).json({error:'Please select a valid project preference.'});
  if(!propertyTypes.length) return res.status(400).json({error:'Please select at least one property type.'});
  if(!['WITHIN_7_DAYS','WITHIN_30_DAYS','WITHIN_3_MONTHS','RESEARCHING'].includes(timeline)) return res.status(400).json({error:'Please select your buying timeline.'});
  if(!['YES','AFTER_CALL','NOT_YET'].includes(siteVisit)) return res.status(400).json({error:'Please select your site-visit preference.'});
  if(b.consent!==true) return res.status(400).json({error:'Consent is required so the PropVeda team can contact you about this enquiry.'});
  const createdAt=new Date().toISOString();
  const leadId=id('lead');
  const qualification=leadQualification({timeline,siteVisit});
  const buyer=buyerProfile({
    name,budgetMax,locations:[location],propertyTypes,purpose,
    sizeMin:b.sizeMin||null,sizeMax:b.sizeMax||null,timeline,
    priorities:Array.isArray(b.priorities)?b.priorities.map(x=>cleanLeadText(x,40)).slice(0,8):[]
  });
  const users=read('users');
  let user=users.find(x=>String(x.contact||'').replace(/\D/g,'').slice(-10)===phone);
  if(user) {
    user.name=name; user.email=email||user.email||''; user.purpose=purpose; user.budget=budgetMax;
    user.areas=[location]; user.updatedAt=createdAt;
  } else {
    user={id:id('usr'),name,contact:phone,email,purpose,budget:budgetMax,areas:[location],riskPreference:'UNKNOWN',createdAt,updatedAt:createdAt};
    users.push(user);
  }
  write('users',users);
  buyer.source='PUBLIC_BUYER_INTAKE';
  const buyers=read('buyers'); buyers.push(buyer); write('buyers',buyers.slice(-500));
  const consent={id:id('consent'),userId:user.id,purpose:'PROPERTY_MATCHING_AND_CALLBACK',granted:true,channel:'PUBLIC_WEB_FORM',policyVersion:'1.0',grantedAt:createdAt,withdrawnAt:null};
  const consents=read('consents'); consents.push(consent); write('consents',consents);
  const lead={
    leadId,crmUserId:user.id,buyerId:buyer.buyerId,name,phone,email,
    budgetMax,purpose,location,preferredProject,propertyTypes,timeline,siteVisit,
    priorities:buyer.priorities,consentId:consent.id,consentGrantedAt:createdAt,
    qualification,qualificationNote:qualification==='HOT'?'Near-term timeline and site-visit intent reported by buyer; verify by phone.':qualification==='WARM'?'Some buying intent reported; confirm budget and visit readiness by phone.':'Early-stage enquiry; nurture before scheduling a visit.',
    source:'PROPVEDA_PUBLIC_FORM',status:'NEW',createdAt,updatedAt:createdAt,
    whatsappNotification:{status:'PENDING',sentAt:null}
  };
  await persistLead(lead);
  crmEvent('QUALIFIED_BUYER_LEAD_RECEIVED',leadId,{crmUserId:user.id,buyerId:buyer.buyerId,qualification,preferredProject,source:lead.source});
  audit('PUBLIC_BUYER_LEAD_RECEIVED',leadId,{crmUserId:user.id,buyerId:buyer.buyerId,qualification,preferredProject,consentId:consent.id});
  const notification=await notifyLeadOnWhatsApp(lead);
  lead.whatsappNotification=notification; lead.updatedAt=new Date().toISOString();
  await persistLead(lead);
  crmEvent('LEAD_WHATSAPP_NOTIFICATION_'+notification.status,leadId,{qualification,errorCode:notification.errorCode||null});
  res.status(201).json({
    accepted:true,leadReference:leadId,qualification,
    message:'Thank you. Your enquiry is saved. Our team will contact you to confirm the details.',
    notificationStatus:notification.status==='SENT'?'SENT':notification.status==='FAILED'?'RETRY_REQUIRED':'PENDING_CONFIGURATION'
  });
});
app.get('/api/lead-inbox', async (req,res) => {
  if(!leadAdminAuthorized(req)) return res.status(String(process.env.LEAD_ADMIN_TOKEN || '').trim()?401:503).json({error:String(process.env.LEAD_ADMIN_TOKEN || '').trim()?'Admin authorization required.':'Lead inbox is disabled until LEAD_ADMIN_TOKEN is configured.',diagnostics:leadAuthDiagnostics(req)});
  const leads=await listLeads();
  leads.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
  res.json({count:leads.length,leads});
});
app.patch('/api/lead-inbox/:leadId', async (req,res) => {
  if(!leadAdminAuthorized(req)) return res.status(String(process.env.LEAD_ADMIN_TOKEN || '').trim()?401:503).json({error:String(process.env.LEAD_ADMIN_TOKEN || '').trim()?'Admin authorization required.':'Lead inbox is disabled until LEAD_ADMIN_TOKEN is configured.',diagnostics:leadAuthDiagnostics(req)});
  const status=String(req.body?.status||'').toUpperCase();
  if(!['NEW','CONTACTED','QUALIFIED','CLOSED_WON','CLOSED_LOST','NURTURE'].includes(status)) return res.status(400).json({error:status==='VISIT_SCHEDULED'?'Schedule a real site visit to set this status.':'Invalid lead status.'});
  const lead=await getLead(req.params.leadId);
  if(!lead) return res.status(404).json({error:'Lead not found.'});
  const updatedAt=new Date().toISOString();
  if(supabaseLeadStore.configured) {
    try {
      const result=await supabaseLeadStore.manageSiteVisit({action:'SET_LEAD_STATUS',leadId:lead.leadId,patch:{status,updatedAt}});
      crmEvent('LEAD_STATUS_UPDATED',lead.leadId,{status}); audit('LEAD_STATUS_UPDATED',lead.leadId,{status});
      return res.json({leadId:lead.leadId,status:result.status,updatedAt:result.updatedAt});
    } catch(error) { return siteVisitRpcError(res,error); }
  }
  try {
    const result=await withSiteVisitLeadLock(lead.leadId,async()=>{
      const current=await getLead(lead.leadId);
      if(!current) throw new Error('Lead not found.');
      const active=(await listVisits(current.leadId)).some(x=>['SCHEDULED','CONFIRMED'].includes(x.status));
      if(active) throw new Error('Active site visits prevent independent lead status changes.');
      current.status=status;current.updatedAt=updatedAt;await persistLead(current);
      return current;
    });
    crmEvent('LEAD_STATUS_UPDATED',lead.leadId,{status}); audit('LEAD_STATUS_UPDATED',lead.leadId,{status});
    return res.json({leadId:result.leadId,status:result.status,updatedAt:result.updatedAt});
  } catch(error) { return siteVisitRpcError(res,error); }
});

// Admin-only site visit management linked to qualified buyer leads.
const SITE_VISIT_STATUSES = new Set(['SCHEDULED','CONFIRMED','COMPLETED','CANCELLED','NO_SHOW']);
const cleanVisitText = (value, max=160) => String(value || '').trim().replace(/\s+/g, ' ').slice(0, max);
const siteVisitLeadQueues = new Map();

// The JSON MVP fallback is serialized per lead within this Node process.
// Supabase-backed deployments use the database RPC below for cross-process locking.
async function withSiteVisitLeadLock(leadId, task) {
  const prior = siteVisitLeadQueues.get(leadId) || Promise.resolve();
  let release;
  const current = new Promise(resolve => { release = resolve; });
  siteVisitLeadQueues.set(leadId, current);
  await prior;
  try { return await task(); }
  finally {
    release();
    if (siteVisitLeadQueues.get(leadId) === current) siteVisitLeadQueues.delete(leadId);
  }
}
function siteVisitRpcError(res, error) {
  const message = String(error?.message || '');
  if (/P0002|not found/i.test(message)) return res.status(404).json({error:message.includes('Lead')?'Lead not found.':'Site visit not found.'});
  if (/23505|23514|closed site visit|already belongs/i.test(message)) return res.status(409).json({error:message.replace(/^.*?: /,'')});
  if (/22023|invalid|required/i.test(message)) return res.status(400).json({error:message.replace(/^.*?: /,'')});
  console.error('Site visit transaction failed:', message.slice(0,300));
  return res.status(503).json({error:'Site visit could not be saved. Please retry.'});
}
app.get('/api/lead-inbox/:leadId/site-visits', async (req,res) => {
  const lead=await getLead(req.params.leadId);
  if(!lead) return res.status(404).json({error:'Lead not found.'});
  const visits=await listVisits(lead.leadId);
  visits.sort((a,b)=>String(a.scheduledAt).localeCompare(String(b.scheduledAt)));
  res.json({leadId:lead.leadId,count:visits.length,visits});
});
app.post('/api/lead-inbox/:leadId/site-visits', async (req,res) => {
  const lead=await getLead(req.params.leadId);
  if(!lead) return res.status(404).json({error:'Lead not found.'});
  const b=req.body||{};
  const project=String(b.project||'').trim().toUpperCase();
  const scheduledAt=String(b.scheduledAt||'').trim();
  const parsedAt=new Date(scheduledAt);
  const requestKey=String(req.get('Idempotency-Key')||b.requestKey||'').trim();
  if(!/^[A-Za-z0-9._:-]{8,128}$/.test(requestKey)) return res.status(400).json({error:'A valid Idempotency-Key is required.'});
  if(!['BARELA','KATANGI'].includes(project)) return res.status(400).json({error:'Select Barela or Katangi for the visit.'});
  if(['BARELA','KATANGI'].includes(lead.preferredProject)&&lead.preferredProject!==project)
    return res.status(400).json({error:'Selected project does not match this lead preference.'});
  if(!scheduledAt||Number.isNaN(parsedAt.getTime())||!/(Z|[+-]\d{2}:?\d{2})$/i.test(scheduledAt))
    return res.status(400).json({error:'Provide a valid visit date and time with timezone.'});
  if(parsedAt.getTime()<Date.now()-60000) return res.status(400).json({error:'Visit time must be in the future.'});
  const now=new Date().toISOString();
  const visit={
    visitId:id('visit'),leadId:lead.leadId,project,scheduledAt:parsedAt.toISOString(),
    status:'SCHEDULED',previousLeadStatus:lead.status==='VISIT_SCHEDULED'?'QUALIFIED':lead.status,
    assignedTo:cleanVisitText(b.assignedTo,80),notes:cleanVisitText(b.notes,500),feedback:'',
    createdAt:now,updatedAt:now
  };
  if(supabaseLeadStore.configured) {
    try {
      const result=await supabaseLeadStore.manageSiteVisit({action:'SCHEDULE',leadId:lead.leadId,visit,requestKey});
      return res.status(result?.duplicate?200:201).json(result.visit);
    } catch(error) { return siteVisitRpcError(res,error); }
  }
  try {
    const saved=await withSiteVisitLeadLock(lead.leadId,async()=>{
      const currentLead=await getLead(lead.leadId);
      if(!currentLead) throw new Error('Lead not found.');
      const existing=(await listVisits(lead.leadId)).find(x=>x.requestKey===requestKey);
      if(existing) return {visit:existing,duplicate:true};
      const activeVisits=(await listVisits(lead.leadId)).filter(x=>['SCHEDULED','CONFIRMED'].includes(x.status));
      visit.previousLeadStatus=activeVisits[0]?.previousLeadStatus||(currentLead.status==='VISIT_SCHEDULED'?'QUALIFIED':currentLead.status);
      visit.requestKey=requestKey;
      await persistVisit(visit);
      currentLead.status='VISIT_SCHEDULED';currentLead.updatedAt=now;await persistLead(currentLead);
      return {visit,duplicate:false};
    });
    if(!saved.duplicate) {
      crmEvent('SITE_VISIT_SCHEDULED',lead.leadId,{visitId:saved.visit.visitId,project,scheduledAt:saved.visit.scheduledAt});
      audit('SITE_VISIT_SCHEDULED',lead.leadId,{visitId:saved.visit.visitId,project,scheduledAt:saved.visit.scheduledAt});
    }
    return res.status(saved.duplicate?200:201).json(saved.visit);
  } catch(error) { return siteVisitRpcError(res,error); }
});
app.patch('/api/site-visits/:visitId', async (req,res) => {
  const initial=await getVisit(req.params.visitId);
  if(!initial) return res.status(404).json({error:'Site visit not found.'});
  const b=req.body||{};
  if(b.status!==undefined&&!SITE_VISIT_STATUSES.has(String(b.status).trim().toUpperCase()))
    return res.status(400).json({error:'Invalid site visit status.'});
  if(b.status===undefined&&b.feedback===undefined&&b.assignedTo===undefined&&b.notes===undefined)
    return res.status(400).json({error:'Provide at least one visit field to update.'});
  const patch={
    ...(b.status!==undefined?{status:String(b.status).trim().toUpperCase()}:{}),
    ...(b.feedback!==undefined?{feedback:cleanVisitText(b.feedback,1000)}:{}),
    ...(b.assignedTo!==undefined?{assignedTo:cleanVisitText(b.assignedTo,80)}:{}),
    ...(b.notes!==undefined?{notes:cleanVisitText(b.notes,500)}:{})
  };
  if(supabaseLeadStore.configured) {
    try {
      const result=await supabaseLeadStore.manageSiteVisit({action:'UPDATE',leadId:initial.leadId,visitId:initial.visitId,patch});
      return res.json(result.visit);
    } catch(error) { return siteVisitRpcError(res,error); }
  }
  try {
    const saved=await withSiteVisitLeadLock(initial.leadId,async()=>{
      const visit=await getVisit(req.params.visitId);
      if(!visit) throw new Error('Site visit not found.');
      const closedStatuses=new Set(['COMPLETED','CANCELLED','NO_SHOW']);
      const activeStatuses=new Set(['SCHEDULED','CONFIRMED']);
      const nextStatus=patch.status||visit.status;
      if(closedStatuses.has(visit.status)&&activeStatuses.has(nextStatus))
        throw new Error('A closed site visit cannot be reopened. Schedule a new visit instead.');
      Object.assign(visit,patch);
      visit.updatedAt=new Date().toISOString();
      await persistVisit(visit);
      if(closedStatuses.has(visit.status)) {
        const visits=await listVisits(visit.leadId);
        const hasActiveVisit=visits.some(x=>activeStatuses.has(x.status));
        const currentLead=await getLead(visit.leadId);
        if(!hasActiveVisit&&currentLead&&currentLead.status==='VISIT_SCHEDULED') {
          const allowedRestoreStatuses=new Set(['NEW','CONTACTED','QUALIFIED','CLOSED_WON','CLOSED_LOST','NURTURE']);
          const restoredStatus=allowedRestoreStatuses.has(visit.previousLeadStatus)?visit.previousLeadStatus:'QUALIFIED';
          currentLead.status=restoredStatus;currentLead.updatedAt=visit.updatedAt;await persistLead(currentLead);
          crmEvent('SITE_VISIT_LEAD_STATUS_RESTORED',currentLead.leadId,{visitId:visit.visitId,status:restoredStatus});
          audit('SITE_VISIT_LEAD_STATUS_RESTORED',currentLead.leadId,{visitId:visit.visitId,status:restoredStatus});
        }
      }
      return visit;
    });
    crmEvent('SITE_VISIT_UPDATED',saved.leadId,{visitId:saved.visitId,status:saved.status});
    audit('SITE_VISIT_UPDATED',saved.leadId,{visitId:saved.visitId,status:saved.status});
    return res.json(saved);
  } catch(error) { return siteVisitRpcError(res,error); }
});

app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); });
app.get('*', (req, res) => res.sendFile(path.join(FRONTEND, 'index.html')));
async function startServer() {
  assertLeadStorageConfig({
    configured: supabaseLeadStore.configured,
    partiallyConfigured: supabaseLeadStore.partiallyConfigured
  });
  if (supabaseLeadStore.configured) {
    const migration = await supabaseLeadStore.importLegacyIfEmpty(read('lead_submissions'), read('site_visits'));
    if (migration.imported) console.log('Imported legacy lead data into Supabase:', migration.leads, 'leads,', migration.visits, 'visits');
    else console.log('Supabase durable lead storage enabled.');
  } else {
    console.log('Supabase not configured; using local JSON lead storage.');
  }
  app.listen(PORT, () => console.log(`PropVeda AI MVP running on ${PORT}`));
}
startServer().catch(error => {
  console.error('PropVeda startup failed:', error.message);
  process.exit(1);
});
