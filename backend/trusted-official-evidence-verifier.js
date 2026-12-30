'use strict';

const { fingerprint } = require('./provenance');

function parseHttpsUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:') return null;
    // Credentials in evidence URLs can leak secrets and must never be trusted.
    if (url.username || url.password) return null;
    return url;
  } catch (_) {
    return null;
  }
}

function normalizeOfficialName(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase('en-IN')
    .replace(/[.()]/g, ' ').replace(/\s+/g, ' ').trim();
}

function recordMatchesMapping(recordPayload, mapping) {
  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!isRecord(recordPayload) || !isRecord(mapping)) return false;

  const fields = ['districtLgdCode', 'tehsilLgdCode', 'villageLgdCode'];
  for (const key of fields) {
    const recordValue = recordPayload[key];
    const mappingValue = mapping[key];
    const validCode = value =>
      (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) &&
      String(value).trim().length > 0;

    // Empty, missing, or malformed identifiers must never match each other.
    if (!validCode(recordValue) || !validCode(mappingValue)) return false;
    if (String(recordValue).trim() !== String(mappingValue).trim()) return false;
  }

  if (typeof recordPayload.officialName !== 'string' ||
      typeof mapping.officialName !== 'string') return false;
  const recordName = normalizeOfficialName(recordPayload.officialName);
  const mappingName = normalizeOfficialName(mapping.officialName);
  if (!recordName || !mappingName) return false;

  return recordName === mappingName;
}

function isValidIsoDate(value) {
  if (!value || typeof value !== 'string') return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

function createTrustedOfficialEvidenceVerifier({
  sourceRegistry = [],
  trustedSourcePolicies = [],
  verifyReviewAttestation
} = {}) {
  const sources = new Map(
    (Array.isArray(sourceRegistry) ? sourceRegistry : [])
      .filter(source => source && source.key)
      .map(source => [String(source.key), source])
  );
  const policies = new Map(
    (Array.isArray(trustedSourcePolicies) ? trustedSourcePolicies : [])
      .filter(policy => policy && policy.sourceKey)
      .map(policy => [String(policy.sourceKey), policy])
  );

  return function isTrustedOfficialEvidence(evidence = {}, mapping = {}) {
    try {
      if (typeof verifyReviewAttestation !== 'function') return false;

      const sourceKey = String(evidence.sourceKey || '');
      const source = sources.get(sourceKey);
      const policy = policies.get(sourceKey);
      if (!source || !policy || policy.enabled !== true) return false;

      const sourceUrl = parseHttpsUrl(evidence.sourceUrl);
      const registryUrl = parseHttpsUrl(source.baseUrl);
      if (!sourceUrl || !registryUrl) return false;

      const allowedOrigins = Array.isArray(policy.allowedOrigins)
        ? policy.allowedOrigins
        : [];
      if (!allowedOrigins.includes(sourceUrl.origin)) return false;
      if (sourceUrl.origin !== registryUrl.origin) return false;

      if (evidence.sourceAuthority !== source.authority) return false;
      if (!String(evidence.sourceReference || '').trim()) return false;
      if (!isValidIsoDate(evidence.reportDate)) return false;
      if (!isValidIsoDate(evidence.retrievedAt)) return false;
      const nowMs = Date.now();
      const retrievedAtMs = Date.parse(evidence.retrievedAt);
      const reportDateMs = Date.parse(evidence.reportDate);
      const maxClockSkewMs = 5 * 60 * 1000;
      if (retrievedAtMs > nowMs + maxClockSkewMs) return false;
      // A source report cannot be dated after the moment it was retrieved.
      if (reportDateMs > retrievedAtMs) return false;

      if (!recordMatchesMapping(evidence.recordPayload, mapping)) return false;
      const actualFingerprint = fingerprint(evidence.recordPayload);
      if (evidence.recordFingerprint !== actualFingerprint) return false;

      const attestation = evidence.reviewAttestation;
      if (!attestation || typeof attestation !== 'object') return false;
      if (!String(attestation.reviewerId || '').trim()) return false;
      if (!isValidIsoDate(attestation.reviewedAt)) return false;
      const reviewedAtMs = Date.parse(attestation.reviewedAt);
      if (reviewedAtMs < retrievedAtMs) return false;
      if (reviewedAtMs > nowMs + maxClockSkewMs) return false;
      if (!String(attestation.policyVersion || '').trim()) return false;
      if (!String(attestation.signature || '').trim()) return false;

      return verifyReviewAttestation(attestation, evidence, mapping) === true;
    } catch (_) {
      return false;
    }
  };
}

module.exports = {
  parseHttpsUrl,
  isValidIsoDate,
  recordMatchesMapping,
  createTrustedOfficialEvidenceVerifier
};
