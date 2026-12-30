'use strict';

const crypto = require('crypto');

class SupabaseNarmadaAuditStore {
  constructor({ url = process.env.SUPABASE_URL, serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY, fetchImpl = global.fetch } = {}) {
    this.url = String(url || '').replace(/\/+$/, '');
    this.serviceRoleKey = String(serviceRoleKey || '');
    this.fetchImpl = fetchImpl;
  }


  async recordVillageIdentityResolution(action, entityId, details, status, reviewer = null) {
    if (!this.url || !this.serviceRoleKey || typeof this.fetchImpl !== 'function') {
      throw new Error('Durable Narmada X resolution storage is not configured.');
    }
    if (action !== 'NARMADA_X_VILLAGE_IDENTITY_RESOLUTION' ||
        typeof entityId !== 'string' || !entityId.trim() || entityId.length > 200 ||
        !details || typeof details !== 'object' || Array.isArray(details) ||
        !['VERIFIED', 'CANDIDATE', 'CONFLICT', 'PENDING'].includes(status)) {
      throw new Error('A valid village-identity resolution event is required.');
    }
    const verifiedReviewer = status === 'VERIFIED' ? reviewer : null;
    if (status === 'VERIFIED' && (!verifiedReviewer || !verifiedReviewer.reviewerId || !verifiedReviewer.keyId)) {
      throw new Error('A VERIFIED resolution requires its signed reviewer identity.');
    }
    const eventId = crypto.randomUUID();
    const args = {
      p_event_id: eventId,
      p_action: action,
      p_entity_id: entityId,
      p_details: details,
      p_status: status,
      p_reviewer_id: verifiedReviewer ? verifiedReviewer.reviewerId : null,
      p_key_id: verifiedReviewer ? verifiedReviewer.keyId : null
    };
    const headers = { apikey: this.serviceRoleKey, 'Content-Type': 'application/json' };
    if (!this.serviceRoleKey.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + this.serviceRoleKey;
    const response = await this.fetchImpl(this.url + '/rest/v1/rpc/record_narmada_x_village_identity_resolution', {
      method: 'POST', headers, body: JSON.stringify(args)
    });
    const body = await response.text();
    if (!response.ok) {
      const error = new Error('Atomic Narmada X resolution issuance failed (' + response.status + '): ' + body.slice(0, 300));
      error.status = response.status;
      throw error;
    }
    const result = body ? JSON.parse(body) : null;
    if (!result || result.event_id !== eventId || result.status !== status) {
      throw new Error('Atomic resolution audit was not durably acknowledged.');
    }
    return { eventId, createdAt: result.created_at };
  }

  async appendNarmadaAuditEvent(action, entityId, details = {}) {
    if (!this.url || !this.serviceRoleKey || typeof this.fetchImpl !== 'function') {
      throw new Error('Durable Narmada X audit storage is not configured.');
    }
    if (typeof action !== 'string' || !action.trim() || action.length > 120 ||
        typeof entityId !== 'string' || !entityId.trim() || entityId.length > 200 ||
        !details || typeof details !== 'object' || Array.isArray(details)) {
      throw new Error('A valid Narmada X audit event is required.');
    }
    const headers = { apikey: this.serviceRoleKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
    if (!this.serviceRoleKey.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + this.serviceRoleKey;
    const event = {
      event_id: crypto.randomUUID(),
      action,
      entity_id: entityId,
      details,
      created_at: new Date().toISOString()
    };
    const response = await this.fetchImpl(this.url + '/rest/v1/narmada_x_audit_events', {
      method: 'POST',
      headers,
      body: JSON.stringify(event)
    });
    const body = await response.text();
    if (!response.ok) {
      const error = new Error('Narmada X audit insert failed (' + response.status + '): ' + body.slice(0, 300));
      error.status = response.status;
      throw error;
    }
    return { eventId: event.event_id, createdAt: event.created_at };
  }
}

module.exports = { SupabaseNarmadaAuditStore };
