'use strict';

const assert = require('assert');
const { fingerprint } = require('./provenance');
const { createTrustedOfficialEvidenceVerifier, recordMatchesMapping } = require('./trusted-official-evidence-verifier');

const now = new Date().toISOString();
const source = {
  key: 'TEST_GOV_SOURCE',
  authority: 'Synthetic Government Authority',
  baseUrl: 'https://records.example.gov'
};
const policy = {
  sourceKey: 'TEST_GOV_SOURCE',
  enabled: true,
  allowedOrigins: ['https://records.example.gov']
};
const mapping = {
  districtLgdCode: 'TEST-D',
  tehsilLgdCode: 'TEST-T',
  villageLgdCode: 'TEST-V',
  officialName: 'Synthetic Village'
};

function fixture(overrides = {}) {
  const recordPayload = {
    districtLgdCode: mapping.districtLgdCode,
    tehsilLgdCode: mapping.tehsilLgdCode,
    villageLgdCode: mapping.villageLgdCode,
    officialName: mapping.officialName
  };
  const evidence = {
    sourceKey: 'TEST_GOV_SOURCE',
    sourceAuthority: source.authority,
    sourceReference: 'SYNTHETIC-REF-001',
    sourceUrl: 'https://records.example.gov/villages/TEST-V',
    reportDate: now,
    retrievedAt: now,
    recordPayload,
    recordFingerprint: fingerprint(recordPayload),
    reviewAttestation: {
      reviewerId: 'synthetic-reviewer',
      reviewedAt: now,
      policyVersion: 'test-policy-v1',
      signature: 'synthetic-test-signature'
    },
    ...overrides
  };
  if (overrides.recordPayload && !Object.prototype.hasOwnProperty.call(overrides, 'recordFingerprint')) {
    evidence.recordFingerprint = fingerprint(evidence.recordPayload);
  }
  return evidence;
}

function run() {
  let checks = 0;
  const pass = (condition, message) => {
    assert.ok(condition, message);
    checks += 1;
  };

  const trusted = createTrustedOfficialEvidenceVerifier({
    sourceRegistry: [source],
    trustedSourcePolicies: [policy],
    verifyReviewAttestation: () => true
  });
  pass(trusted(fixture(), mapping) === true, 'valid synthetic fixture should pass injected test attestation');
  const validRecordPayload = fixture().recordPayload;
  pass(recordMatchesMapping(validRecordPayload, mapping) === true,
    'complete LGD identifiers and official name should match');
  pass(recordMatchesMapping(validRecordPayload, null) === false,
    'null mapping must fail closed');
  pass(recordMatchesMapping(validRecordPayload, undefined) === false,
    'undefined mapping must fail closed');
  pass(recordMatchesMapping(validRecordPayload, []) === false,
    'array mapping must fail closed');
  pass(recordMatchesMapping(validRecordPayload, {}) === false,
    'empty mapping must fail closed');
  pass(recordMatchesMapping(null, mapping) === false,
    'null evidence payload must fail closed');
  pass(recordMatchesMapping([], mapping) === false,
    'array evidence payload must fail closed');

  for (const key of ['districtLgdCode', 'tehsilLgdCode', 'villageLgdCode']) {
    const blankEvidence = { ...validRecordPayload, [key]: '   ' };
    pass(recordMatchesMapping(blankEvidence, mapping) === false,
      'blank evidence ' + key + ' must fail closed');
    const blankMapping = { ...mapping, [key]: '' };
    pass(recordMatchesMapping(validRecordPayload, blankMapping) === false,
      'blank mapping ' + key + ' must fail closed');
  }
  pass(recordMatchesMapping({ ...validRecordPayload, officialName: '  ' }, mapping) === false,
    'blank evidence official name must fail closed');
  pass(recordMatchesMapping(validRecordPayload, { ...mapping, officialName: '' }) === false,
    'blank mapping official name must fail closed');


  const noPolicy = createTrustedOfficialEvidenceVerifier({
    sourceRegistry: [source],
    verifyReviewAttestation: () => true
  });
  pass(noPolicy(fixture(), mapping) === false, 'missing policy must fail closed');

  const disabledPolicy = createTrustedOfficialEvidenceVerifier({
    sourceRegistry: [source],
    trustedSourcePolicies: [{ ...policy, enabled: false }],
    verifyReviewAttestation: () => true
  });
  pass(disabledPolicy(fixture(), mapping) === false, 'disabled policy must fail closed');

  pass(trusted(fixture({ sourceUrl: 'https://evil.example.gov/record' }), mapping) === false,
    'unapproved origin must fail');
  pass(trusted(fixture({ sourceUrl: 'http://records.example.gov/record' }), mapping) === false,
    'non-HTTPS source must fail');
  pass(trusted(fixture({ sourceUrl: 'https://user:secret@records.example.gov/record' }), mapping) === false,
    'credential-bearing evidence URL must fail');
  pass(createTrustedOfficialEvidenceVerifier({
    sourceRegistry: [{ ...source, baseUrl: 'https://user:secret@records.example.gov' }],
    trustedSourcePolicies: [policy],
    verifyReviewAttestation: () => true
  })(fixture(), mapping) === false, 'credential-bearing registry URL must fail');
  pass(trusted(fixture({ sourceAuthority: 'Untrusted Authority' }), mapping) === false,
    'authority mismatch must fail');
  pass(trusted(fixture({ recordFingerprint: '0'.repeat(64) }), mapping) === false,
    'payload fingerprint mismatch must fail');

  pass(trusted(fixture({ recordPayload: {
    districtLgdCode: 'OTHER-D', tehsilLgdCode: 'TEST-T', villageLgdCode: 'TEST-V', officialName: 'Synthetic Village'
  } }), mapping) === false, 'district LGD mismatch must fail');
  pass(trusted(fixture({ recordPayload: {
    districtLgdCode: 'TEST-D', tehsilLgdCode: 'OTHER-T', villageLgdCode: 'TEST-V', officialName: 'Synthetic Village'
  } }), mapping) === false, 'tehsil LGD mismatch must fail');
  pass(trusted(fixture({ recordPayload: {
    districtLgdCode: 'TEST-D', tehsilLgdCode: 'TEST-T', villageLgdCode: 'OTHER-V', officialName: 'Synthetic Village'
  } }), mapping) === false, 'village LGD mismatch must fail');
  pass(trusted(fixture({ recordPayload: {
    districtLgdCode: 'TEST-D', tehsilLgdCode: 'TEST-T', villageLgdCode: 'TEST-V', officialName: 'Different Village'
  } }), mapping) === false, 'official village name mismatch must fail');
  pass(trusted(fixture({ recordPayload: {
    districtLgdCode: 'TEST-D', tehsilLgdCode: 'TEST-T', villageLgdCode: 'TEST-V', officialName: '  SYNTHETIC VILLAGE  '
  } }), mapping) === true, 'normalized official name match should pass');
  pass(trusted(fixture({ reviewAttestation: null }), mapping) === false,
    'missing review attestation must fail');
  pass(trusted(fixture(), mapping) === true, 'review callback true is required for success');

  const earlierReview = fixture({
    retrievedAt: new Date(Date.parse(now) - 60 * 1000).toISOString(),
    reviewAttestation: {
      reviewerId: 'synthetic-reviewer',
      reviewedAt: new Date(Date.parse(now) - 120 * 1000).toISOString(),
      policyVersion: 'test-policy-v1',
      signature: 'synthetic-test-signature'
    }
  });
  pass(trusted(earlierReview, mapping) === false,
    'review signed before evidence retrieval must fail');

  const futureReview = fixture({
    reviewAttestation: {
      reviewerId: 'synthetic-reviewer',
      reviewedAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      policyVersion: 'test-policy-v1',
      signature: 'synthetic-test-signature'
    }
  });
  pass(trusted(futureReview, mapping) === false,
    'future-dated reviewer signature must fail');

  const malformedReviewTime = fixture({
    reviewAttestation: {
      reviewerId: 'synthetic-reviewer',
      reviewedAt: 'not-a-date',
      policyVersion: 'test-policy-v1',
      signature: 'synthetic-test-signature'
    }
  });
  pass(trusted(malformedReviewTime, mapping) === false,
    'malformed reviewer timestamp must fail');

  const futureReport = fixture({
    reportDate: new Date(Date.parse(now) + 1000).toISOString()
  });
  pass(trusted(futureReport, mapping) === false,
    'any report date after retrieval must fail');

  const futureRetrieval = fixture({
    retrievedAt: new Date(Date.now() + 60 * 60 * 1000).toISOString()
  });
  pass(trusted(futureRetrieval, mapping) === false,
    'future-dated evidence retrieval must fail');

  const rejectedReview = createTrustedOfficialEvidenceVerifier({
    sourceRegistry: [source],
    trustedSourcePolicies: [policy],
    verifyReviewAttestation: () => false
  });
  pass(rejectedReview(fixture(), mapping) === false, 'review callback false must fail');

  const throwingReview = createTrustedOfficialEvidenceVerifier({
    sourceRegistry: [source],
    trustedSourcePolicies: [policy],
    verifyReviewAttestation: () => { throw new Error('synthetic failure'); }
  });
  pass(throwingReview(fixture(), mapping) === false, 'review callback exception must fail closed');

  const noCallback = createTrustedOfficialEvidenceVerifier({
    sourceRegistry: [source],
    trustedSourcePolicies: [policy]
  });
  pass(noCallback(fixture(), mapping) === false, 'missing review callback must fail closed');

  console.log('Trusted official evidence verifier tests passed: ' + checks);
  return checks;
}

if (require.main === module) run();

module.exports = { run };
