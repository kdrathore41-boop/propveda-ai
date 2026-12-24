
'use strict';

const assert = require('assert');
const express = require('express');
const router = require('./legal-intelligence-routes');

async function runTests() {
  const app = express();
  app.use('/api/legal', router);

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', () => {
      resolve(instance);
    });
    instance.once('error', reject);
  });

  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}/api/legal`;

    // Test 1: Overview API
    const overviewResponse = await fetch(`${baseUrl}/overview`);
    assert.strictEqual(overviewResponse.status, 200);

    const overview = await overviewResponse.json();
    assert.strictEqual(overview.module, 'Legal Intelligence');
    console.log('PASS: Legal overview API');

    // Test 2: Sources API
    const sourcesResponse = await fetch(`${baseUrl}/sources`);
    assert.strictEqual(sourcesResponse.status, 200);

    const sources = await sourcesResponse.json();
    assert(sources.count > 0);
    assert(Array.isArray(sources.sources));
    console.log('PASS: Legal sources API');

    // Test 3: Acts API
    const actsResponse = await fetch(`${baseUrl}/acts`);
    assert.strictEqual(actsResponse.status, 200);

    const acts = await actsResponse.json();
    assert(acts.count > 0);
    assert(Array.isArray(acts.acts));
    console.log('PASS: Legal acts API');

    // Test 4: Madhya Pradesh filter
    const mpResponse = await fetch(
      `${baseUrl}/acts?jurisdiction=MADHYA_PRADESH`
    );
    assert.strictEqual(mpResponse.status, 200);

    const mpActs = await mpResponse.json();
    assert(mpActs.count > 0);
    assert(
      mpActs.acts.every(
        act => act.jurisdiction === 'MADHYA_PRADESH'
      )
    );
    console.log('PASS: Madhya Pradesh acts API filter');

    // Test 5: Related MP legal instruments API
    const instrumentsResponse = await fetch(`${baseUrl}/instruments?jurisdiction=MADHYA_PRADESH`);
    assert.strictEqual(instrumentsResponse.status, 200);
    const instruments = await instrumentsResponse.json();
    assert(instruments.count >= 9);
    assert(instruments.instruments.every(item => item.jurisdiction === 'MADHYA_PRADESH'));
    assert(instruments.instruments.every(item => ['SOURCE_FOUND', 'OFFICIAL_GAZETTE_COPY_LOCATED'].includes(item.verificationStatus)));
    const amendment2023 = instruments.instruments.find(item => item.id === 'MP_NAGAR_PALIKA_COLONY_RULES_AMENDMENT_2023');
    assert(amendment2023);
    assert.strictEqual(amendment2023.documentLocated, true);
    assert.strictEqual(amendment2023.fullTextRetrieved, false);
    const colonizer1998 = instruments.instruments.find(item => item.id === 'MP_NAGAR_PALIKA_COLONIZER_RULES_1998');
    assert(colonizer1998.amendmentReferences.includes('2020-03-17'));
    assert.strictEqual(colonizer1998.currentnessStatus, 'NOT_ASSESSED');
    console.log('PASS: MP legal instruments API and status safeguards');

    console.log('ALL 5 API TESTS PASSED');
  } finally {
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
}

runTests().catch(error => {
  console.error('API TEST FAILED:', error);
  process.exitCode = 1;
});
