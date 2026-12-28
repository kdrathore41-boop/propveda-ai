'use strict';

// Canonical Node-side frame only. No secret, MAC generation, or RPC integration
// lives here; the matching PostgreSQL encoder must be independently tested.
const DOMAIN = Buffer.from('NARMADA_X_DATABASE_RPC_PROOF_V1', 'utf8');
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const SCHEMAS = Object.freeze({
  revoke: [
    ['p_reviewer_id', 'text', 120], ['p_key_id', 'text', 120],
    ['p_revoked_by', 'text', 120], ['p_actor_key_id', 'text', 120],
    ['p_reason', 'text', 500], ['p_event_id', 'uuid', 36]
  ],
  register: [
    ['p_reviewer_id', 'text', 120], ['p_key_id', 'text', 120],
    ['p_public_key_pem', 'text', 4096], ['p_can_revoke_keys', 'boolean', 5],
    ['p_can_register_keys', 'boolean', 5], ['p_valid_from', 'timestamp', 24],
    ['p_valid_until', 'timestamp', 24], ['p_registered_by', 'text', 120],
    ['p_actor_key_id', 'text', 120], ['p_reason', 'text', 500],
    ['p_event_id', 'uuid', 36]
  ],
  rotate: [
    ['p_reviewer_id', 'text', 120], ['p_old_key_id', 'text', 120],
    ['p_new_key_id', 'text', 120], ['p_new_public_key_pem', 'text', 4096],
    ['p_can_revoke_keys', 'boolean', 5], ['p_valid_from', 'timestamp', 24],
    ['p_valid_until', 'timestamp', 24], ['p_rotated_by', 'text', 120],
    ['p_actor_key_id', 'text', 120], ['p_reason', 'text', 500],
    ['p_registration_event_id', 'uuid', 36], ['p_retirement_event_id', 'uuid', 36]
  ]
});

function encodeLengthPrefixed(value, maxBytes, field) {
  if (typeof value !== 'string' || value.length === 0) throw new Error(field + ' must be a non-empty string');
  // PostgreSQL text cannot contain NUL and UTF-8 cannot encode unpaired UTF-16 surrogates.
  // Reject rather than letting Buffer.from silently replace malformed code units.
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit === 0) throw new Error(field + ' must not contain NUL');
    if (unit >= 0xD800 && unit <= 0xDBFF) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xDC00 && next <= 0xDFFF)) throw new Error(field + ' must contain valid Unicode scalar values');
      i += 1;
    } else if (unit >= 0xDC00 && unit <= 0xDFFF) {
      throw new Error(field + ' must contain valid Unicode scalar values');
    }
  }
  if (value.normalize('NFC') !== value) throw new Error(field + ' must be NFC-normalized');
  const bytes = Buffer.from(value, 'utf8');
  if (bytes.length > maxBytes) throw new Error(field + ' exceeds its UTF-8 byte limit');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length, 0);
  return Buffer.concat([length, bytes]);
}

function canonicalField(value, type, maxBytes, field) {
  let canonical;
  if (type === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(field + ' must be boolean');
    canonical = value ? 'true' : 'false';
  } else {
    if (typeof value !== 'string' || !value.trim()) throw new Error(field + ' is required');
    if (value.trim() !== value) throw new Error(field + ' must not contain leading or trailing whitespace');
    canonical = value;
    if (field.endsWith('_pem')) {
      // PEM encoders conventionally append one final LF (or CRLF). Preserve
      // those exact bytes while still rejecting leading whitespace and extra
      // trailing whitespace that would make signed intent ambiguous.
      const pemBody = canonical.endsWith('\\r\\n') ? canonical.slice(0, -2)
        : canonical.endsWith('\\n') ? canonical.slice(0, -1) : canonical;
      if (canonical.trimStart() !== canonical || pemBody.trimEnd() !== pemBody) {
        throw new Error(field + ' must not contain leading or extra trailing whitespace');
      }
    } else if (canonical.trim() !== canonical) {
      throw new Error(field + ' must not contain leading or trailing whitespace');
    }
    if (type === 'uuid') {
      if (!UUID_V4.test(value)) throw new Error(field + ' must be a canonical lowercase UUID v4');
    } else if (type === 'timestamp') {
      const date = new Date(value);
      if (!TIMESTAMP.test(value) || value.slice(0, 4) === '0000' || !Number.isFinite(date.getTime()) || date.toISOString() !== value) {
        throw new Error(field + ' must be canonical UTC ISO-8601 with millisecond precision');
      }
    }
  }
  return encodeLengthPrefixed(canonical, maxBytes, field);
}

function buildReviewerRpcProofFrame(operation, input = {}) {
  const schema = SCHEMAS[operation];
  if (!schema) throw new Error('Unsupported reviewer RPC proof operation');
  const parts = [encodeLengthPrefixed(DOMAIN.toString('utf8'), 64, 'domain'),
    encodeLengthPrefixed(operation, 16, 'operation')];
  // Key version and issue time are framed before operation arguments so the
  // database can reject unknown/retired proof keys and stale proofs.
  if (!Object.prototype.hasOwnProperty.call(input, 'p_proof_key_id')) throw new Error('p_proof_key_id is required');
  if (!Object.prototype.hasOwnProperty.call(input, 'p_proof_issued_at')) throw new Error('p_proof_issued_at is required');
  parts.push(canonicalField(input.p_proof_key_id, 'text', 120, 'p_proof_key_id'));
  parts.push(canonicalField(input.p_proof_issued_at, 'timestamp', 24, 'p_proof_issued_at'));
  for (const [name, type, maxBytes] of schema) {
    if (!Object.prototype.hasOwnProperty.call(input, name)) throw new Error(name + ' is required');
    parts.push(canonicalField(input[name], type, maxBytes, name));
  }
  return Buffer.concat(parts);
}

module.exports = { buildReviewerRpcProofFrame, REVIEWER_RPC_PROOF_SCHEMAS: SCHEMAS };
