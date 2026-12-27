'use strict';

const OFFICIAL_SOURCE_TYPES = new Set(['GOVERNMENT_OFFICIAL', 'GOVERNMENT_LGD_EXPORT']);

function normalizeName(value) {
  return String(value || '')
    .normalize('NFKC')
    .trim()
    .toLocaleLowerCase('en-IN')
    .replace(/[.()]/g, ' ')
    .replace(/\\s+/g, ' ');
}

function hasOfficialEvidence(evidence = {}) {
  return Boolean(
    OFFICIAL_SOURCE_TYPES.has(evidence.sourceType) &&
    evidence.sourceAuthority &&
    evidence.sourceReference &&
    evidence.sourceUrl &&
    /^https:\/\//i.test(evidence.sourceUrl) &&
    evidence.reportDate &&
    evidence.retrievedAt
  );
}

function validateMapping(mapping = {}) {
  const required = ['districtLgdCode', 'tehsilLgdCode', 'villageLgdCode', 'officialName'];
  const missing = required.filter(key => !String(mapping[key] || '').trim());
  if (missing.length) return { valid: false, status: 'CANDIDATE', reason: 'MAPPING_FIELDS_MISSING', missing };
  if (!hasOfficialEvidence(mapping.evidence)) {
    return { valid: false, status: 'CANDIDATE', reason: 'OFFICIAL_EVIDENCE_INCOMPLETE', missingEvidence: true };
  }
  return { valid: true, status: 'VERIFIED', reason: 'OFFICIAL_EVIDENCE_COMPLETE' };
}

function resolveVillageIdentity(input = {}, mappings = []) {
  const villageName = normalizeName(input.villageName || input.village || '');
  if (!villageName) {
    return { status: 'PENDING', matchCount: 0, reason: 'VILLAGE_NAME_REQUIRED', mapping: null };
  }

  const candidates = (Array.isArray(mappings) ? mappings : []).filter(mapping => {
    const names = [mapping.officialName, ...(Array.isArray(mapping.aliases) ? mapping.aliases : [])]
      .map(normalizeName)
      .filter(Boolean);
    return names.includes(villageName);
  });

  if (!candidates.length) {
    return { status: 'PENDING', matchCount: 0, reason: 'NO_EXACT_VILLAGE_MATCH', mapping: null };
  }

  const parentConflicts = candidates.filter(mapping =>
    (input.districtLgdCode && String(mapping.districtLgdCode) !== String(input.districtLgdCode)) ||
    (input.tehsilLgdCode && String(mapping.tehsilLgdCode) !== String(input.tehsilLgdCode))
  );

  if (parentConflicts.length || candidates.length > 1) {
    return {
      status: 'CONFLICT',
      matchCount: candidates.length,
      reason: parentConflicts.length ? 'PARENT_ADMINISTRATIVE_CODE_MISMATCH' : 'MULTIPLE_VILLAGE_MATCHES',
      mapping: null
    };
  }

  const mapping = candidates[0];
  const validation = validateMapping(mapping);
  return {
    status: validation.valid ? 'VERIFIED' : 'CANDIDATE',
    matchCount: 1,
    reason: validation.reason,
    mapping: validation.valid ? {
      districtLgdCode: String(mapping.districtLgdCode),
      tehsilLgdCode: String(mapping.tehsilLgdCode),
      villageLgdCode: String(mapping.villageLgdCode),
      officialName: mapping.officialName,
      evidence: mapping.evidence
    } : null
  };
}

module.exports = { normalizeName, validateMapping, resolveVillageIdentity };
