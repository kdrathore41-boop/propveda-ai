const assert = require('assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'index.html'), 'utf8');
const leadInbox = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'lead-inbox.html'), 'utf8');
const checks = [
  ['admin token input exists', html.includes('id="adminTokenInput"')],
  ['unlock control exists', html.includes('onclick="setAdminToken()"')],
  ['lock control exists', html.includes('onclick="clearAdminToken()"')],
  ['token held in page memory', html.includes("adminToken=''")],
  ['authorization header attached centrally', html.includes("headers.Authorization='Bearer '+adminToken")],
  ['existing request headers preserved', html.includes("const headers={...(o.headers||{})}")],
  ['request options preserved', html.includes('fetch(u,{...o,headers})')],
  ['unlock reloads protected dashboard data', html.includes('if(adminToken){loadAll();loadPortfolio();}')],
  ['lock clears private view by reload', html.includes('window.location.reload()')],
  ['no persistent browser storage for admin token', !/localStorage|sessionStorage/.test(html)],
  ['lead inbox renders the actual current status as selected', leadInbox.includes("String(x.status||'NEW').toUpperCase()===s?' selected':'')")],
  ['lead inbox keeps NEW as fallback only when status is missing', leadInbox.includes("String(x.status||'NEW').toUpperCase()") && leadInbox.includes("map(s=>'<option value=\"')")],
  ['discovery location text is HTML-escaped', html.includes("(p.locations||[]).map(x=>'Location: '+esc(x))")],
  ['discovery type and purpose text are HTML-escaped', html.includes("(p.propertyTypes||[]).map(x=>'Type: '+esc(x))") && html.includes("p.purpose?'Purpose: '+esc(p.purpose):null")]
];
for (const [name, ok] of checks) { console.log((ok ? 'PASS: ' : 'FAIL: ') + name); assert.ok(ok, name); }
console.log('Dashboard admin-auth UI checks: '+checks.length+'/'+checks.length+' PASS');
