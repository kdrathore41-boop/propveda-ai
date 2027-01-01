const assert = require('assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const formStart = html.indexOf('id="documentEntryPanel"');
const formEnd = html.indexOf('id="evidenceEntryPanel"', formStart);
assert.ok(formStart >= 0 && formEnd > formStart, 'document entry form must exist');
const form = html.slice(formStart, formEnd);
const uploadStart = html.indexOf('async function analyzeManagedDocumentFile()');
const saveStart = html.indexOf('async function savePropertyDocument(event)', uploadStart);
assert.ok(uploadStart >= 0 && saveStart > uploadStart, 'upload and save handlers must exist');
const upload = html.slice(uploadStart, saveStart);

assert.match(form, /type="file"[^>]*accept="[^"]*application\/pdf[^"]*image\/jpeg[^"]*image\/png[^"]*image\/webp/i, 'file picker must accept only supported document formats');
assert.match(upload, /file\.size>10\*1024\*1024/, 'frontend must reject files over 10 MB');
assert.match(upload, /form\.append\('document',file\)/, 'upload must use the document multipart field');
assert.match(upload, /Authorization:'Bearer '\+adminToken/, 'upload must send the in-memory Admin token');
assert.match(upload, /result\.verification!=='NOT_VERIFIED'/, 'upload must refuse unexpected verification states');
assert.match(upload, /result\.retention!=='NOT_STORED_BY_THIS_ENDPOINT'/, 'upload must confirm transient-only retention');
assert.match(upload, /managedDocumentText.*\.value=result\.extractedText/s, 'extracted text must populate the review field');
assert.match(form, /Save Extracted Text as Review-Required Record/, 'saving must be an explicit separate user action');
assert.match(form, /does not retain the original file/i, 'UI must disclose original-file non-retention');
assert.match(form, /only the text and metadata are stored as REVIEW_REQUIRED/i, 'UI must distinguish text persistence from original-file storage');

console.log('Document upload UI static checks: 10/10 PASS');
