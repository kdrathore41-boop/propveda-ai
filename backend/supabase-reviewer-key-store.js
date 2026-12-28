'use strict';

const crypto = require('crypto');

class SupabaseReviewerKeyStore {
  constructor({ url = process.env.SUPABASE_URL, serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY, fetchImpl = global.fetch } = {}) {
    this.url = String(url || '').replace(/\\/+$/, '');
    this.serviceRoleKey = String(serviceRoleKey || '');
    this.fetchImpl = fetchImpl;
  }

  get configured() {
    return Boolean(this.url && this.serviceRoleKey && typeof this.fetchImpl === 'function');
  }

  async revokeReviewerKey({ reviewerId, keyId, revokedBy, reason, eventId = crypto.randomUUID() } = {}) {
    if (!this.configured) throw new Error('Reviewer key storage is not configured.');
    const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
    const input = {
      p_reviewer_id: clean(reviewerId, 120),
      p_key_id: clean(keyId, 120),
      p_revoked_by: clean(revokedBy, 120),
      p_reason: clean(reason, 500),
      p_event_id: eventId
    };
    if (!input.p_reviewer_id || !input.p_key_id || !input.p_revoked_by || !input.p_reason) {
      throw new Error('Reviewer, key, revoking actor, and reason are required.');
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.p_event_id)) {
      throw new Error('A valid UUID event ID is required.');
    }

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
