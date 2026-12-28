function isUnattestedVerifiedWrite(value) {
  return String(value == null ? '' : value).trim().toUpperCase() === 'VERIFIED';
}

module.exports = { isUnattestedVerifiedWrite };
