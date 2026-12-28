'use strict';

function validateCanonicalReviewerText(value, maxBytes, field, { allowPemTrailingNewline = false } = {}) {
  if (typeof value !== 'string' || value.length === 0) throw new Error(field + ' is required and must be a non-empty string');
  if (value.includes('\u0000')) throw new Error(field + ' must not contain NUL');
  if (value.normalize('NFC') !== value) throw new Error(field + ' must be NFC-normalized');
  if (allowPemTrailingNewline) {
    const body = value.endsWith('\\r\\n') ? value.slice(0, -2)
      : value.endsWith('\\n') ? value.slice(0, -1) : value;
    if (value.trimStart() !== value || body.trimEnd() !== body) {
      throw new Error(field + ' must not contain leading or extra trailing whitespace');
    }
  } else if (value.trim() !== value) {
    throw new Error(field + ' must not have leading or trailing whitespace');
  }
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xD800 && unit <= 0xDBFF) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xDC00 && next <= 0xDFFF)) throw new Error(field + ' contains malformed Unicode');
      i += 1;
    } else if (unit >= 0xDC00 && unit <= 0xDFFF) {
      throw new Error(field + ' contains malformed Unicode');
    }
  }
  if (Buffer.byteLength(value, 'utf8') > maxBytes) throw new Error(field + ' exceeds its UTF-8 byte limit');
  return value;
}

module.exports = { validateCanonicalReviewerText };
