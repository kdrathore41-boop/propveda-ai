'use strict';

const assert = require('assert');
const { resolveVillageIdentity, validateMapping, validateRegistryHierarchy, normalizeName } = require('./village-identity-registry');

// Synthetic fixture only: not a government record and not proof of a real village mapping.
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

// This callback simulates a separately configured trusted verifier for unit testing only.
// Production must inject a verifier backed by an approved source registry/review process.
const trustedTestVerifier = evidence => evidence.sourceReference === 'TEST-REPORT-001';

const checks = [];
checks.push(['same tehsil LGD code under different districts is a hierarchy conflict', validateRegistryHierarchy([
  { districtLgdCode: '411', tehsilLgdCode: '7024', districtName: 'District A', tehsilName: 'Tehsil X' },
  { districtLgdCode: '412', tehsilLgdCode: '7024', districtName: 'District B', tehsilName: 'Tehsil X' }
]).reason === 'TEHSIL_LGD_CODE_HIERARCHY_COLLISION']);
checks.push(['same district LGD code with different district names is a conflict', validateRegistryHierarchy([
  { districtLgdCode: '411', tehsilLgdCode: '7024', districtName: 'District A' },
  { districtLgdCode: '411', tehsilLgdCode: '7025', districtName: 'District B' }
]).reason === 'DISTRICT_LGD_CODE_NAME_COLLISION']);
checks.push(['non-numeric administrative LGD code is rejected', validateRegistryHierarchy([
  { districtLgdCode: 'DIST-411', tehsilLgdCode: '7024' }
]).reason === 'INVALID_ADMINISTRATIVE_LGD_CODE']);
checks.push(['same district and tehsil hierarchy remains valid', validateRegistryHierarchy([
  { districtLgdCode: '411', tehsilLgdCode: '7024', districtName: 'District A', tehsilName: 'Tehsil X' },
  { districtLgdCode: '411', tehsilLgdCode: '7025', districtName: 'District A', tehsilName: 'Tehsil Y' }
]).valid === true]);
checks.push(['resolver blocks registry-wide tehsil hierarchy collision', resolveVillageIdentity(
  { villageName: 'Baitla' },
  [official, { ...official, districtLgdCode: '412' }],
  { isTrustedOfficialEvidence: trustedTestVerifier }
).reason === 'TEHSIL_LGD_CODE_HIERARCHY_COLLISION']);
checks.push(['normalizes spacing and case', normalizeName('  BAITLA   Village ') === 'baitla village']);
checks.push(['trims spaces left by punctuation normalization', normalizeName(' (Baitla) ') === 'baitla']);
checks.push(['complete metadata alone cannot verify', validateMapping(official).status === 'CANDIDATE']);
checks.push(['trusted verifier can confirm the synthetic fixture', validateMapping(official, { isTrustedOfficialEvidence: trustedTestVerifier }).status === 'VERIFIED']);
checks.push(['untrusted verifier result remains candidate', validateMapping(official, { isTrustedOfficialEvidence: () => false }).status === 'CANDIDATE']);
checks.push(['verifier exception fails closed', validateMapping(official, { isTrustedOfficialEvidence: () => { throw new Error('verification unavailable'); } }).status === 'CANDIDATE']);
checks.push(['missing source metadata remains candidate', validateMapping({ ...official, evidence: {} }, { isTrustedOfficialEvidence: trustedTestVerifier }).status === 'CANDIDATE']);
checks.push(['exact village match remains candidate without trusted verifier', resolveVillageIdentity({ villageName: 'Baitla' }, [official]).status === 'CANDIDATE']);
checks.push(['exact village match verifies only with trusted verifier', resolveVillageIdentity({ villageName: 'Baitla' }, [official], { isTrustedOfficialEvidence: trustedTestVerifier }).status === 'VERIFIED']);
checks.push(['missing village name stays pending', resolveVillageIdentity({}, [official], { isTrustedOfficialEvidence: trustedTestVerifier }).status === 'PENDING']);
checks.push(['unknown village stays pending', resolveVillageIdentity({ villageName: 'Unknown' }, [official], { isTrustedOfficialEvidence: trustedTestVerifier }).status === 'PENDING']);
checks.push(['wrong parent tehsil is blocked as conflict', resolveVillageIdentity({ villageName: 'Baitla', tehsilLgdCode: '3631' }, [official], { isTrustedOfficialEvidence: trustedTestVerifier }).status === 'CONFLICT']);
checks.push(['duplicate village candidates are a conflict', resolveVillageIdentity({ villageName: 'Baitla' }, [official, { ...official, tehsilLgdCode: '3631' }], { isTrustedOfficialEvidence: trustedTestVerifier }).status === 'CONFLICT']);
checks.push(['duplicate identical village LGD code records are a conflict', resolveVillageIdentity({ villageName: 'Baitla' }, [official, { ...official }], { isTrustedOfficialEvidence: trustedTestVerifier }).status === 'CONFLICT']);
checks.push(['village LGD code reused under a different name is a conflict', resolveVillageIdentity({ villageName: 'Baitla' }, [official, { ...official, officialName: 'Other Village', aliases: [] }], { isTrustedOfficialEvidence: trustedTestVerifier }).reason === 'DUPLICATE_VILLAGE_LGD_CODE']);
checks.push(['alias can match but missing evidence remains candidate', resolveVillageIdentity({ villageName: 'Baitla Village' }, [{ ...official, evidence: {} }], { isTrustedOfficialEvidence: trustedTestVerifier }).status === 'CANDIDATE']);

let passed = 0;
for (const [name, ok] of checks) {
  console.log((ok ? 'PASS: ' : 'FAIL: ') + name);
  if (ok) passed++;
}
console.log('Village identity registry tests: ' + passed + '/' + checks.length + ' PASS');
if (passed !== checks.length) process.exit(1);
