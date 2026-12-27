'use strict';

const assert = require('assert');
const { resolveVillageIdentity, validateMapping, normalizeName } = require('./village-identity-registry');

const official = {
  officialName: 'Baitla',
  aliases: ['Baitla Village'],
  districtLgdCode: '411',
  tehsilLgdCode: '7024',
  villageLgdCode: '927935',
  evidence: {
    sourceType: 'GOVERNMENT_OFFICIAL',
    sourceAuthority: 'Test Government Directory',
    sourceReference: 'TEST-REPORT-001',
    sourceUrl: 'https://example.gov.in/lgd/report',
    reportDate: '2026-12-01',
    retrievedAt: '2026-12-27T00:00:00.000Z'
  }
};

const checks = [];
checks.push(['normalizes spacing and case', normalizeName('  BAITLA   Village ') === 'baitla village']);
checks.push(['complete official evidence validates', validateMapping(official).status === 'VERIFIED']);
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
