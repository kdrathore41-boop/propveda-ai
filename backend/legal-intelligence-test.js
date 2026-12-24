
'use strict';

const assert = require('assert');

const {
  listLegalSources,
  listLegalActs,
  listLegalInstruments,
  getLegalOverview,
  validateLegalUpdate,
  createLegalUpdateDraft,
  UPDATE_STATUSES
} = require('./legal-intelligence');

function runTests() {
  console.log('Narmada X Legal Intelligence Tests');
  console.log('----------------------------------');

  // Test 1: Official source registry
  const sources = listLegalSources();
  assert(Array.isArray(sources), 'Sources must be an array.');
  assert(sources.length > 0, 'At least one source is required.');
  console.log('PASS: Legal sources list');

  // Test 2: Law catalog
  const acts = listLegalActs();
  assert(Array.isArray(acts), 'Acts must be an array.');
  assert(acts.length > 0, 'Law catalog must not be empty.');
  console.log('PASS: Legal acts catalog');

  // Test 3: Main law catalog must not present the 1998 instrument as the current catalog entry
  const mpColonizerCatalog = acts.find(act => act.topics.includes('COLONIZER'));
  assert(mpColonizerCatalog, 'A colony-development instrument must be present in the main catalog.');
  assert.strictEqual(mpColonizerCatalog.id, 'MP_NAGAR_PALIKA_COLONY_RULES_2021');
  assert.strictEqual(mpColonizerCatalog.currentnessStatus, 'NOT_ASSESSED');
  assert.strictEqual(
    acts.some(act => act.id === 'MP_COLONIZER_RULES_1998'),
    false,
    '1998 rules must remain in the instrument history, not the main catalog entry.'
  );
  console.log('PASS: Main catalog and historical instrument separation');

  // Test 3: Madhya Pradesh law filter
  const mpActs = listLegalActs('MADHYA_PRADESH');
  assert(mpActs.length > 0, 'MP laws must exist.');
  assert(
    mpActs.every(act => act.jurisdiction === 'MADHYA_PRADESH'),
    'MP filter returned an incorrect jurisdiction.'
  );
  console.log('PASS: Madhya Pradesh law filter');

  // Test 4: MP legal instruments remain separate and unverified
  const instruments = listLegalInstruments('MADHYA_PRADESH');
  assert(instruments.length >= 8, 'Expected separately catalogued MP instruments.');
  assert(instruments.every(item => item.officialIndexUrl.startsWith('https://')));
  assert(instruments.every(item => ['SOURCE_FOUND', 'OFFICIAL_GAZETTE_COPY_LOCATED'].includes(item.verificationStatus)));
  assert(instruments.filter(item => item.verificationStatus === 'SOURCE_FOUND').every(item => item.officialDocumentUrl === null));
  assert(instruments.every(item => item.legalReviewRequired === true));
  const colonizer1998 = instruments.find(item => item.id === 'MP_NAGAR_PALIKA_COLONIZER_RULES_1998');
  const colony2021 = instruments.find(item => item.id === 'MP_NAGAR_PALIKA_COLONY_RULES_2021');
  assert(colonizer1998, '1998 colonizer rules must remain separately catalogued.');
  assert(colonizer1998.amendmentReferences.includes('2020-03-17'));
  assert.strictEqual(colonizer1998.currentnessStatus, 'NOT_ASSESSED');
  assert.strictEqual(colony2021.currentnessStatus, 'NOT_ASSESSED');
  assert(colony2021.amendmentReferences.includes('2023-05-26'));
  const amendment2023 = instruments.find(item => item.id === 'MP_NAGAR_PALIKA_COLONY_RULES_AMENDMENT_2023');
  assert(amendment2023, 'The 2023 colony rules amendment must be separately catalogued.');
  assert.strictEqual(amendment2023.notificationNumber, '12 F 1-15/2021/18-3');
  assert.strictEqual(amendment2023.gazetteDate, '2023-05-26');
  assert.strictEqual(amendment2023.verificationStatus, 'OFFICIAL_GAZETTE_COPY_LOCATED');
  assert.strictEqual(amendment2023.documentLocated, true);
  assert.strictEqual(amendment2023.fullTextRetrieved, false);
  assert.deepStrictEqual(amendment2023.affectedProvisions, ['Rule 23(3)', 'Rule 23(6)']);
  assert(!['REPEALED', 'SUPERSEDED'].includes(colonizer1998.currentnessStatus));
  console.log('PASS: MP instrument registry and evidence-status safeguards');

  // Test 4: Legal overview
  const overview = getLegalOverview();
  assert.strictEqual(overview.module, 'Legal Intelligence');
  assert.strictEqual(overview.liveMonitoringEnabled, false);
  assert.strictEqual(overview.automaticVerificationEnabled, false);
  console.log('PASS: Legal overview and safety defaults');

  // Test 5: Invalid update must be rejected
  const invalid = validateLegalUpdate({});
  assert.strictEqual(invalid.valid, false);
  assert(invalid.errors.length > 0);
  console.log('PASS: Invalid update rejection');

  // Test 6: HTTP source must be rejected
  const httpResult = validateLegalUpdate({
    title: 'Test notification',
    authority: 'Test authority',
    notificationNumber: 'TEST-001',
    sourceUrl: 'http://example.com'
  });
  assert.strictEqual(httpResult.valid, false);
  console.log('PASS: Non-HTTPS source rejection');

  // Test 7: Valid draft must pass basic validation
  const validInput = {
    title: 'Test legal notification',
    authority: 'Government of India',
    notificationNumber: 'TEST-2026-001',
    sourceUrl: 'https://egazette.gov.in/',
    publicationDate: '2026-12-24',
    documentType: 'NOTIFICATION',
    summary: 'Test record only'
  };

  const validation = validateLegalUpdate(validInput);
  assert.strictEqual(validation.valid, true);
  console.log('PASS: Valid draft input');

  // Test 8: Draft must remain pending review
  const draft = createLegalUpdateDraft(validInput);
  assert.strictEqual(draft.accepted, true);
  assert.strictEqual(draft.status, 'PENDING_REVIEW');
  assert.strictEqual(draft.document.verified, false);
  assert.strictEqual(draft.document.reviewedBy, null);
  console.log('PASS: Draft remains unverified pending review');

  // Test 9: Update statuses
  assert(UPDATE_STATUSES.includes('PENDING_REVIEW'));
  assert(UPDATE_STATUSES.includes('VERIFIED'));
  assert(UPDATE_STATUSES.includes('REJECTED'));
  console.log('PASS: Legal update status list');

  console.log('----------------------------------');
  console.log('ALL 11 TESTS PASSED');
}

try {
  runTests();
} catch (error) {
  console.error('TEST FAILED:', error.message);
  process.exitCode = 1;
}
