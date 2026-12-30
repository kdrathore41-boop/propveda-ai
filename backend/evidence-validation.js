const CORE_DIMENSIONS = ['TITLE','LEGAL','FINANCIAL','PLANNING','INFRASTRUCTURE','WATER','DOCUMENT','PROJECT'];
const EXTENDED_DIMENSIONS = ['MORTGAGE_CLOSURE','RISK','ENVIRONMENT','GIS','PROPERTY_IDENTITY','LOCATION'];
const SUPPORTED_DIMENSIONS = new Set([...CORE_DIMENSIONS,...EXTENDED_DIMENSIONS]);
const KNOWN_STATUSES = new Set(['VERIFIED','NOT_CHECKED','UNRESOLVED','CONFLICTING','PARTIALLY_VERIFIED','UNKNOWN','CLEAR']);

function normalizeEvidenceStatus(status) {
  const value = typeof status === 'string' && status.trim() ? status.trim().toUpperCase() : 'NOT_CHECKED';
  if (!KNOWN_STATUSES.has(value) || value === 'CLEAR') return 'UNKNOWN';
  return value;
}
function isOpenEvidenceStatus(status) {
  return normalizeEvidenceStatus(status) !== 'VERIFIED';
}
function summarizeDimensionEvidence(items) {
  const rows = Array.isArray(items) ? items : [];
  const statuses = [...new Set(rows.map(item => normalizeEvidenceStatus(item?.status)))];
  const openStatuses = statuses.filter(status => status !== 'VERIFIED');
  return {
    statuses,
    openStatuses,
    verifiedCount: rows.filter(item => normalizeEvidenceStatus(item?.status) === 'VERIFIED').length,
    unresolvedCount: rows.filter(item => isOpenEvidenceStatus(item?.status)).length
  };
}
function isSupportedEvidenceDimension(dimension) {
  return SUPPORTED_DIMENSIONS.has(String(dimension || '').trim().toUpperCase());
}
function sourceSupportsEvidenceDimension(source, dimension) {
  const value = String(dimension || '').trim().toUpperCase();
  return Array.isArray(source?.dimensions) && source.dimensions.includes(value);
}
function isValidObservedAt(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const text = value.trim();
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return false;
  const datePart = text.match(/^(\\d{4}-\\d{2}-\\d{2})/);
  if (datePart && parsed.toISOString().slice(0, 10) !== datePart[1]) {
    const utcDate = new Date(Date.UTC(
      Number(datePart[1].slice(0, 4)),
      Number(datePart[1].slice(5, 7)) - 1,
      Number(datePart[1].slice(8, 10))
    ));
    if (utcDate.toISOString().slice(0, 10) !== datePart[1]) return false;
  }
  return true;
}
module.exports = {
  CORE_DIMENSIONS,
  normalizeEvidenceStatus,
  isOpenEvidenceStatus,
  summarizeDimensionEvidence,
  isSupportedEvidenceDimension,
  sourceSupportsEvidenceDimension,
  isValidObservedAt
};
