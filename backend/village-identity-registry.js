'use strict';

const OFFICIAL_SOURCE_TYPES = new Set(['GOVERNMENT_OFFICIAL', 'GOVERNMENT_LGD_EXPORT']);

function normalizeName(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase('en-IN')
    .replace(/[.()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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

function validateMapping(mapping = {}, options = {}) {
  const required = ['districtLgdCode', 'tehsilLgdCode', 'villageLgdCode', 'officialName'];
  const missing = required.filter(key => !String(mapping[key] || '').trim());
  if (missing.length) return { valid: false, status: 'CANDIDATE', reason: 'MAPPING_FIELDS_MISSING', missing };

  const evidence = mapping.evidence || {};
  if (!hasOfficialEvidence(evidence)) {
    return { valid: false, status: 'CANDIDATE', reason: 'OFFICIAL_EVIDENCE_INCOMPLETE', missingEvidence: true };
  }

  // Fail closed: only a trusted verifier supplied by the integrating backend may attest
  // that this source was independently checked. User-controlled evidence fields alone
  // can never promote a mapping to VERIFIED.
  if (typeof options.isTrustedOfficialEvidence !== 'function') {
    return { valid: false, status: 'CANDIDATE', reason: 'TRUSTED_SOURCE_VERIFIER_NOT_CONFIGURED' };
  }

  let trusted = false;
  try {
    trusted = options.isTrustedOfficialEvidence(evidence, mapping) === true;
  } catch (_) {
    trusted = false;
  }
  if (!trusted) {
    return { valid: false, status: 'CANDIDATE', reason: 'OFFICIAL_SOURCE_NOT_INDEPENDENTLY_CONFIRMED' };
  }

  return { valid: true, status: 'VERIFIED', reason: 'TRUSTED_SOURCE_VERIFIER_CONFIRMED' };
}


function validateRegistryHierarchy(mappings = []) {
  const registry = Array.isArray(mappings) ? mappings : [];
  const districts = new Map();
  const tehsils = new Map();

  for (const mapping of registry) {
    if (!mapping || typeof mapping !== 'object') {
      return { valid: false, reason: 'INVALID_REGISTRY_RECORD' };
    }
    const districtCode = String(mapping.districtLgdCode || '').trim();
    const tehsilCode = String(mapping.tehsilLgdCode || '').trim();
    if ((districtCode && !/^\\d+$/.test(districtCode)) || (tehsilCode && !/^\\d+$/.test(tehsilCode))) {
      return { valid: false, reason: 'INVALID_ADMINISTRATIVE_LGD_CODE' };
    }

    const districtName = normalizeName(mapping.districtName || '');
    if (districtCode && districtName) {
      const priorName = districts.get(districtCode);
      if (priorName && priorName !== districtName) {
        return { valid: false, reason: 'DISTRICT_LGD_CODE_NAME_COLLISION' };
      }
      districts.set(districtCode, districtName);
    }

    const tehsilName = normalizeName(mapping.tehsilName || '');
    if (tehsilCode) {
      const prior = tehsils.get(tehsilCode);
      if (prior && (prior.districtCode !== districtCode ||
          (prior.tehsilName && tehsilName && prior.tehsilName !== tehsilName))) {
        return { valid: false, reason: 'TEHSIL_LGD_CODE_HIERARCHY_COLLISION' };
      }
      tehsils.set(tehsilCode, { districtCode, tehsilName: tehsilName || (prior && prior.tehsilName) || '' });
    }
  }
  return { valid: true, reason: 'REGISTRY_HIERARCHY_UNAMBIGUOUS' };
}

function resolveVillageIdentity(input = {}, mappings = [], options = {}) {
  const hierarchy = validateRegistryHierarchy(mappings);
  if (!hierarchy.valid) {
    return { status: 'CONFLICT', matchCount: 0, reason: hierarchy.reason, mapping: null };
  }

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

  // A village LGD code must identify exactly one registry record. Even an
  // otherwise identical duplicate is ambiguous and must never be VERIFIED.
  const villageCode = String(mapping.villageLgdCode || '').trim();
  const duplicateVillageCode = villageCode && (Array.isArray(mappings) ? mappings : []).filter(candidate =>
    candidate && String(candidate.villageLgdCode || '').trim() === villageCode
  ).length > 1;

  if (duplicateVillageCode) {
    return {
      status: 'CONFLICT',
      matchCount: candidates.length,
      reason: 'DUPLICATE_VILLAGE_LGD_CODE',
      mapping: null
    };
  }

  const validation = validateMapping(mapping, options);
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

module.exports = { normalizeName, validateMapping, validateRegistryHierarchy, resolveVillageIdentity };
