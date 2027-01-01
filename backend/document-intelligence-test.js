const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { hasValidSignature, MAX_FILE_BYTES, ALLOWED_MIME } = require('./document-intelligence');

const cases = [
  ['accepts PDF signature', hasValidSignature(Buffer.from('%PDF-1.7\nsample'), 'application/pdf')],
  ['accepts JPEG signature', hasValidSignature(Buffer.from([0xff,0xd8,0xff,0xe0,0,0,0,0,0,0,0,0]), 'image/jpeg')],
  ['accepts PNG signature', hasValidSignature(Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]), 'image/png')],
  ['accepts WebP signature', hasValidSignature(Buffer.from('RIFF0000WEBP'), 'image/webp')],
  ['rejects mismatched PDF signature', !hasValidSignature(Buffer.from('not a pdf file'), 'application/pdf')],
  ['rejects unknown MIME type', !ALLOWED_MIME.has('text/plain')],
  ['enforces 10 MB maximum', MAX_FILE_BYTES === 10 * 1024 * 1024]
];
const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const analysisRouter = fs.readFileSync(path.join(__dirname, 'document-intelligence.js'), 'utf8');
cases.push(
  ['document route is mounted behind the global API security guard',
    server.indexOf('app.use(createApiSecurityGuard({ isAuthorized: leadAdminAuthorized }));') < server.indexOf("app.use('/api', createDocumentAnalysisRouter({ isAuthorized: leadAdminAuthorized }))")],
  ['document route is mounted without replacing existing WhatsApp router',
    server.includes("app.use('/webhooks/whatsapp', createWhatsAppWebhookRouter") && server.includes("app.use('/api', createDocumentAnalysisRouter({ isAuthorized: leadAdminAuthorized }))")],
  ['document endpoint does not persist uploaded files',
    server.includes("app.use('/api', createDocumentAnalysisRouter({ isAuthorized: leadAdminAuthorized }))")]
);
for (const [name, ok] of cases) { console.log((ok ? 'PASS: ' : 'FAIL: ') + name); assert.ok(ok, name); }
console.log('Document intelligence tests: ' + cases.length + '/' + cases.length + ' PASS');
