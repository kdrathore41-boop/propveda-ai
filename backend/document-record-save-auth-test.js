const assert = require('assert');
const fs = require('fs');
const path = require('path');

process.env.LEAD_ADMIN_TOKEN = 'document-save-test-secret';
const { app } = require('./server');
const dataDir = path.join(__dirname, '..', 'data');
const documentsPath = path.join(dataDir, 'documents.json');
const auditPath = path.join(dataDir, 'audit.json');
const properties = JSON.parse(fs.readFileSync(path.join(dataDir, 'properties.json'), 'utf8'));
const property = properties[0];
assert.ok(property && property.id, 'test property fixture must exist');

async function postSave(port, authorization) {
  const headers = { 'Content-Type': 'application/json' };
  if (authorization) headers.Authorization = authorization;
  return fetch(`http://127.0.0.1:${port}/api/properties/${encodeURIComponent(property.id)}/documents`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: 'Authorization test document', text: 'Test-only extracted text', type: 'OTHER' })
  });
}

(async () => {
  const originalDocuments = fs.readFileSync(documentsPath);
  const originalAudit = fs.readFileSync(auditPath);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const port = server.address().port;
  try {
    const denied = await postSave(port, null);
    assert.strictEqual(denied.status, 401, 'unauthorized document save must return 401');
    assert.deepStrictEqual(fs.readFileSync(documentsPath), originalDocuments, 'unauthorized save must not change documents');
    assert.deepStrictEqual(fs.readFileSync(auditPath), originalAudit, 'unauthorized save must not change audit');

    const accepted = await postSave(port, 'Bearer document-save-test-secret');
    assert.strictEqual(accepted.status, 201, 'authorized document save should create a review-required record');
    const payload = await accepted.json();
    assert.strictEqual(payload.status, 'REVIEW_REQUIRED');
    assert.strictEqual(payload.text, 'Test-only extracted text');
    assert.strictEqual(payload.propertyId, property.id);
    console.log('Document record save authorization integration tests: 2/2 PASS');
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.writeFileSync(documentsPath, originalDocuments);
    fs.writeFileSync(auditPath, originalAudit);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
