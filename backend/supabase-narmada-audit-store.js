'use strict';

const crypto = require('crypto');

class SupabaseNarmadaAuditStore {
  constructor({ url = process.env.SUPABASE_URL, serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY, fetchImpl = global.fetch } = {}) {
    this.url = String(url || '').replace(/\\/+$/, '');
    this.serviceRoleKey = String(serviceRoleKey || '');
    this.fetchImpl = fetchImpl;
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
