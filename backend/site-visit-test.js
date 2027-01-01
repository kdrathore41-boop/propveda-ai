// Site visit management regression checks.
const fs = require('fs');
const path = require('path');
const read = p => fs.readFileSync(path.join(__dirname, p), 'utf8');
const server = read('server.js');
const security = read('api-security.js');
const inbox = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'lead-inbox.html'), 'utf8');
const checks = [
  ['site visit storage is initialized', server.includes("site_visits: path.join(DATA, 'site_visits.json')") && server.includes("ensureDataFile('site_visits')")],
  ['site visit list endpoint is present', server.includes("app.get('/api/lead-inbox/:leadId/site-visits'")],
  ['site visit creation endpoint is present', server.includes("app.post('/api/lead-inbox/:leadId/site-visits'")],
  ['site visit update endpoint is present', server.includes("app.patch('/api/site-visits/:visitId'")],
  ['site visit reads are protected by the exact API security route', security.includes('/^\\/api\\/lead-inbox\\/[^/]+\\/site-visits$/')],
  ['visit project is limited to Barela and Katangi', server.includes("!['BARELA','KATANGI'].includes(project)")],
  ['visit scheduling validates future timezone-aware date and time', server.includes('Visit time must be in the future.') && server.includes('Provide a valid visit date and time with timezone.')],
  ['visit lifecycle states are constrained', server.includes("['SCHEDULED','CONFIRMED','COMPLETED','CANCELLED','NO_SHOW']")],
  ['closed visits cannot be reopened as active visits', server.includes('A closed site visit cannot be reopened. Schedule a new visit instead.') && server.includes("closedStatuses.has(visit.status)&&activeStatuses.has(nextStatus)") || server.includes('closed site visit cannot be reopened')],
  ['scheduling updates the lead status and audit trail', server.includes("currentLead.status='VISIT_SCHEDULED'") || server.includes("VISIT_SCHEDULED") && server.includes("audit('SITE_VISIT_SCHEDULED'")],
  ['visit stores the lead status to restore after the final active visit', server.includes('previousLeadStatus') && server.includes('activeVisits[0]?.previousLeadStatus') || server.includes('previous_lead_status')],
  ['closing the final active visit restores the lead status and records history', server.includes("['COMPLETED','CANCELLED','NO_SHOW']") && server.includes('!hasActiveVisit') || server.includes('v_has_active') && server.includes("crmEvent('SITE_VISIT_LEAD_STATUS_RESTORED'") && server.includes("audit('SITE_VISIT_LEAD_STATUS_RESTORED'")],
  ['Supabase lifecycle writes use one database RPC', server.includes("manageSiteVisit({action:'SCHEDULE'") && server.includes("manageSiteVisit({action:'UPDATE'")],
  ['local JSON fallback serializes operations per lead', server.includes('withSiteVisitLeadLock') && server.includes('siteVisitLeadQueues')],
  ['schedule requests require idempotency keys', server.includes('A valid Idempotency-Key is required.')],
  ['visit feedback and assignment can be updated', server.includes("feedback:cleanVisitText(b.feedback,1000)") && server.includes("assignedTo:cleanVisitText(b.assignedTo,80)")],
  ['VISIT_SCHEDULED cannot be set manually through lead status API', server.includes("Schedule a real site visit to set this status.")],
  ['lead inbox offers visit scheduling and visit outcome controls', inbox.includes('Schedule a site visit') && inbox.includes('data-visit-update')]
];
let passed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'PASS: ' : 'FAIL: ') + name); if (ok) passed++; }
console.log('Site visit checks: ' + passed + '/' + checks.length);
if (passed !== checks.length) process.exit(1);
