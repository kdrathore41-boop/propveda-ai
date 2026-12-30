'use strict';

const crypto = require('crypto');
const { validateCanonicalReviewerText } = require('./reviewer-key-text');
const { buildReviewerRpcProofFrame } = require('./reviewer-rpc-proof-frame');

class SupabaseReviewerKeyStore {
  constructor({ url = process.env.SUPABASE_URL, serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY, fetchImpl = global.fetch, proofKeysJson = process.env.NARMADA_X_RPC_HMAC_KEYS_JSON, activeProofKeyId = process.env.NARMADA_X_RPC_HMAC_ACTIVE_KEY_ID, now = () => new Date() } = {}) {
    this.url = String(url || '').replace(/\/+$/, '');
    this.serviceRoleKey = String(serviceRoleKey || '');
    this.fetchImpl = fetchImpl;
    this.proofKeysJson = proofKeysJson;
    this.activeProofKeyId = activeProofKeyId;
    this.now = now;
  }

  createRpcProof(operation, input) {
    let keys;
    try { keys = JSON.parse(String(this.proofKeysJson || '')); }
    catch (_) { throw new Error('Reviewer RPC proof signing is not configured.'); }
    if (!keys || Array.isArray(keys) || typeof keys !== 'object' ||
        !/^[A-Za-z0-9._-]{1,80}$/.test(String(this.activeProofKeyId || ''))) {
      throw new Error('Reviewer RPC proof signing is not configured.');
    }
    if (!Object.prototype.hasOwnProperty.call(keys, this.activeProofKeyId)) {
      throw new Error('Active reviewer RPC proof key is unavailable.');
    }
    const secretHex = keys[this.activeProofKeyId];
    if (typeof secretHex !== 'string' || !/^[0-9a-f]{64}$/.test(secretHex)) {
      throw new Error('Active reviewer RPC proof key is unavailable.');
    }
    const issuedAt = this.now().toISOString();
    const proofInput = {
      ...input,
      p_proof_key_id: this.activeProofKeyId,
      p_proof_issued_at: issuedAt
    };
    const frame = buildReviewerRpcProofFrame(operation, proofInput);
    const mac = crypto.createHmac('sha256', Buffer.from(secretHex, 'hex')).update(frame).digest('hex');
    return {
      p_proof_key_id: this.activeProofKeyId,
      p_proof_issued_at: issuedAt,
      p_proof_mac: mac
    };
  }

  get configured() {
    return Boolean(this.url && this.serviceRoleKey && typeof this.fetchImpl === 'function');
  }

  async listReviewerKeys() {
    if (!this.configured) throw new Error('Reviewer key storage is not configured.');
    const headers = { apikey: this.serviceRoleKey };
    if (!this.serviceRoleKey.startsWith('sb_secret_')) {
      headers.Authorization = 'Bearer ' + this.serviceRoleKey;
    }
    const fields = [
      'reviewer_id', 'key_id', 'public_key_pem', 'can_revoke_keys', 'can_register_keys', 'status',
      'valid_from', 'valid_until', 'revoked_at', 'revoked_by',
      'revocation_reason', 'retired_at', 'retired_by', 'retirement_reason'
    ].join(',');
    const response = await this.fetchImpl(
      this.url + '/rest/v1/narmada_x_reviewer_keys?select=' + fields + '&order=reviewer_id.asc,key_id.asc',
      { method: 'GET', headers }
    );
    const body = await response.text();
    if (!response.ok) {
      const error = new Error('Reviewer key lookup failed (' + response.status + '): ' + body.slice(0, 400));
      error.status = response.status;
      throw error;
    }
    const rows = body ? JSON.parse(body) : [];
    if (!Array.isArray(rows)) throw new Error('Reviewer key lookup returned an invalid response.');
    return rows.map(row => ({
      reviewerId: row.reviewer_id,
      keyId: row.key_id,
      publicKeyPem: row.public_key_pem,
      canRevokeKeys: row.can_revoke_keys === true,
      canRegisterKeys: row.can_register_keys === true,
      status: row.status,
      enabled: row.status === 'ACTIVE',
      validFrom: row.valid_from,
      validUntil: row.valid_until,
      revokedAt: row.revoked_at,
      revokedBy: row.revoked_by,
      revocationReason: row.revocation_reason,
      retiredAt: row.retired_at,
      retiredBy: row.retired_by,
      retirementReason: row.retirement_reason
    }));
  }

  async registerReviewerKey({ reviewerId, keyId, publicKeyPem, canRevokeKeys = false, canRegisterKeys = false, validFrom, validUntil, registeredBy, actorKeyId, reason, eventId } = {}) {
    if (!this.configured) throw new Error('Reviewer key storage is not configured.');
    if (canRegisterKeys === true) throw new Error('Registrar capability can only be granted by the database operator.');
    const clean = (value, max, field) => validateCanonicalReviewerText(value, max, field);
    const input = {
      p_reviewer_id: clean(reviewerId, 120, 'reviewerId'), p_key_id: clean(keyId, 120, 'keyId'),
      p_public_key_pem: validateCanonicalReviewerText(publicKeyPem, 4096, 'publicKeyPem', { allowPemTrailingNewline: true }), p_can_revoke_keys: canRevokeKeys === true, p_can_register_keys: canRegisterKeys === true,
      p_valid_from: validFrom, p_valid_until: validUntil,
      p_registered_by: clean(registeredBy, 120, 'registeredBy'), p_actor_key_id: clean(actorKeyId, 120, 'actorKeyId'),
      p_reason: clean(reason, 500, 'reason'), p_event_id: eventId
    };
    if (!input.p_reviewer_id || !input.p_key_id || !input.p_public_key_pem || !input.p_valid_from || !input.p_valid_until || !input.p_registered_by || !input.p_actor_key_id || !input.p_reason) throw new Error('Reviewer, public key, validity, registering actor, and reason are required.');
    if (input.p_public_key_pem.includes('PRIVATE KEY') || !input.p_public_key_pem.startsWith('-----BEGIN PUBLIC KEY-----')) throw new Error('Only a PEM-encoded public key may be registered.');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(input.p_event_id || '')) throw new Error('A valid UUID event ID is required.');
    Object.assign(input, this.createRpcProof('register', input));
    const headers = { apikey: this.serviceRoleKey, 'Content-Type': 'application/json' };
    if (!this.serviceRoleKey.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + this.serviceRoleKey;
    const response = await this.fetchImpl(this.url + '/rest/v1/rpc/register_narmada_x_reviewer_key', { method: 'POST', headers, body: JSON.stringify(input) });
    const body = await response.text();
    if (!response.ok) { const error = new Error('Reviewer key registration failed (' + response.status + '): ' + body.slice(0, 400)); error.status = response.status === 409 || response.status === 23505 ? 409 : response.status; throw error; }
    const result = body ? JSON.parse(body) : null;
    if (!result || result.status !== 'REGISTERED' || result.event_id !== input.p_event_id || result.can_revoke_keys !== input.p_can_revoke_keys || result.can_register_keys !== input.p_can_register_keys) throw new Error('Reviewer key registration was not durably acknowledged.');
    return result;
  }
  async rotateReviewerKey({ reviewerId, oldKeyId, newKeyId, newPublicKeyPem, canRevokeKeys = false, validFrom, validUntil, rotatedBy, actorKeyId, reason, registrationEventId, retirementEventId } = {}) {
    if (!this.configured) throw new Error('Reviewer key storage is not configured.');
    const clean = (value, max, field) => validateCanonicalReviewerText(value, max, field);
    const input = {
      p_reviewer_id: clean(reviewerId, 120, 'reviewerId'), p_old_key_id: clean(oldKeyId, 120, 'oldKeyId'), p_new_key_id: clean(newKeyId, 120, 'newKeyId'),
      p_new_public_key_pem: validateCanonicalReviewerText(newPublicKeyPem, 4096, 'newPublicKeyPem', { allowPemTrailingNewline: true }), p_can_revoke_keys: canRevokeKeys === true,
      p_valid_from: validFrom, p_valid_until: validUntil, p_rotated_by: clean(rotatedBy, 120, 'rotatedBy'),
      p_actor_key_id: clean(actorKeyId, 120, 'actorKeyId'), p_reason: clean(reason, 500, 'reason'),
      p_registration_event_id: registrationEventId, p_retirement_event_id: retirementEventId
    };
    if (!input.p_reviewer_id || !input.p_old_key_id || !input.p_new_key_id || input.p_old_key_id === input.p_new_key_id || !input.p_new_public_key_pem || !input.p_valid_from || !input.p_valid_until || !input.p_rotated_by || !input.p_actor_key_id || !input.p_reason) throw new Error('Reviewer, old/new keys, validity, actor, and reason are required.');
    if (input.p_new_public_key_pem.includes('PRIVATE KEY') || !input.p_new_public_key_pem.startsWith('-----BEGIN PUBLIC KEY-----')) throw new Error('Only a PEM-encoded public key may be rotated in.');
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    if (!uuid.test(input.p_registration_event_id || '') || !uuid.test(input.p_retirement_event_id || '') || input.p_registration_event_id === input.p_retirement_event_id) throw new Error('Two distinct valid UUID event IDs are required.');
    Object.assign(input, this.createRpcProof('rotate', input));
    const headers = { apikey: this.serviceRoleKey, 'Content-Type': 'application/json' };
    if (!this.serviceRoleKey.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + this.serviceRoleKey;
    const response = await this.fetchImpl(this.url + '/rest/v1/rpc/rotate_narmada_x_reviewer_key', { method: 'POST', headers, body: JSON.stringify(input) });
    const body = await response.text();
    if (!response.ok) { const error = new Error('Reviewer key rotation failed (' + response.status + '): ' + body.slice(0, 400)); error.status = response.status === 409 || response.status === 23505 ? 409 : response.status; throw error; }
    const result = body ? JSON.parse(body) : null;
    if (!result || result.status !== 'ROTATED' || result.registration_event_id !== input.p_registration_event_id || result.retirement_event_id !== input.p_retirement_event_id) throw new Error('Reviewer key rotation was not durably acknowledged.');
    return result;
  }
  async revokeReviewerKey({ reviewerId, keyId, revokedBy, actorKeyId, reason, eventId = crypto.randomUUID() } = {}) {
    if (!this.configured) throw new Error('Reviewer key storage is not configured.');
    const clean = (value, max, field) => validateCanonicalReviewerText(value, max, field);
    const input = {
      p_reviewer_id: clean(reviewerId, 120, 'reviewerId'),
      p_key_id: clean(keyId, 120, 'keyId'),
      p_revoked_by: clean(revokedBy, 120, 'revokedBy'),
      p_actor_key_id: clean(actorKeyId, 120, 'actorKeyId'),
      p_reason: clean(reason, 500, 'reason'),
      p_event_id: eventId
    };
    if (!input.p_reviewer_id || !input.p_key_id || !input.p_revoked_by || !input.p_actor_key_id || !input.p_reason) {
      throw new Error('Reviewer, key, revoking actor, and reason are required.');
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(input.p_event_id)) {
      throw new Error('A valid UUID event ID is required.');
    }

    Object.assign(input, this.createRpcProof('revoke', input));

    const headers = {
      apikey: this.serviceRoleKey,
      'Content-Type': 'application/json'
    };
    if (this.serviceRoleKey.startsWith('sb_secret_')) {
      delete headers.Authorization;
    } else {
      headers.Authorization = 'Bearer ' + this.serviceRoleKey;
    }

    const response = await this.fetchImpl(this.url + '/rest/v1/rpc/revoke_narmada_x_reviewer_key', {
      method: 'POST',
      headers,
      body: JSON.stringify(input)
    });
    const body = await response.text();
    if (!response.ok) {
      const error = new Error('Reviewer key revocation failed (' + response.status + '): ' + body.slice(0, 400));
      error.status = response.status;
      throw error;
    }
    const result = body ? JSON.parse(body) : null;
    if (!result || result.status !== 'REVOKED' || result.event_id !== input.p_event_id) {
      throw new Error('Reviewer key revocation was not durably acknowledged.');
    }
    return result;
  }
}

module.exports = { SupabaseReviewerKeyStore };
