'use strict';

const assert = require('assert');
const { resolveVillageIdentity, validateMapping, normalizeName } = require('./village-identity-registry');

// Synthetic fixture only: these values are not a government record or a real verification.
const official = {
  officialName: 'Baitla',
  aliases: ['Baitla Village'],
  districtLgdCode: '411',
  tehsilLgdCode: '7024',
  villageLgdCode: '927935',
  evidence: {
    sourceType: 'GOVERNMENT_OFFICIAL',
    sourceAuthority: 'Synthetic test authority',
    sourceReference: 'TEST-REPORT-001',
    sourceUrl: 'https://example.gov.in/lgd/report',
    reportDate: '2026-12-01',
    retrievedAt: '2026-12-27T00:00:00.000Z',
    verification: {
      status: 'CONFIRMED',
      method: 'MANUAL_SOURCE_REVIEW',
      verifiedBy: 'Synthetic test reviewer',
      verifiedAt: '2026-12-27T00:05:00.000Z',
      verificationReference: 'TEST-REVIEW-001'
    }
  }
};

const checks = [];
checks.push(['normalizes spacing and case', normalizeName('  BAITLA   Village ') === 'baitla village']);
checks.push(['trims spaces left by punctuation normalization', normalizeName(' (Baitla) ') === 'baitla']);
checks.push(['complete source metadata and review attestation validate', validateMapping(official).status === 'VERIFIED']);
checks.push(['source metadata without review attestation never verifies', validateMapping({ ...official, evidence: { ...official.evidence, verification: undefined } }).status === 'CANDIDATE']);
checks.push(['missing official evidence never verifies', validateMapping({ ...official, evidence: {} }).status === 'CANDIDATE']);
checks.push(['exact official village name resolves', resolveVillageIdentity({ villageName: 'Baitla' }, [official]).status === 'VERIFIED']);
checks.push(['missing village name stays pending', resolveVillageIdentity({}, [official]).status === 'PENDING']);
checks.push(['unknown village stays pending', resolveVillageIdentity({ villageName: 'Unknown' }, [official]).status === 'PENDING']);
checks.push(['wrong parent tehsil is blocked as conflict', resolveVillageIdentity({ villageName: 'Baitla', tehsilLgdCode: '3631' }, [official]).status === 'CONFLICT']);
checks.push(['duplicate village candidates are a conflict', resolveVillageIdentity({ villageName: 'Baitla' }, [official, { ...official, tehsilLgdCode: '3631' }]).status === 'CONFLICT']);
checks.push(['alias can match but evidence remains required', resolveVillageIdentity({ villageName: 'Baitla Village' }, [{ ...official, evidence: {} }]).status === 'CANDIDATE']);

let passed = 0;
for (const [name, ok] of checks) {
  console.log((ok ? 'PASS: ' : 'FAIL: ') + name);
  if (ok) passed++;
}
console.log('Village identity registry tests: ' + passed + '/' + checks.length + ' PASS');
if (passed !== checks.length) process.exit(1);
