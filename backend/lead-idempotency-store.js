'use strict';

class LeadIdempotencyStore {
  constructor({ url = process.env.SUPABASE_URL, serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY, fetchImpl = global.fetch } = {}) {
    this.url = String(url || '').replace(/\\/+$/, '');
    this.serviceRoleKey = String(serviceRoleKey || '');
    this.fetchImpl = fetchImpl;
  }

  get configured() {
    return Boolean(this.url && this.serviceRoleKey);
  }

  async request(query, options = {}) {
    if (!this.configured) throw new Error('Supabase is not configured for durable idempotency.');
    if (typeof this.fetchImpl !== 'function') throw new Error('Node.js fetch is unavailable; use Node 18 or newer.');
    const response = await this.fetchImpl(this.url + '/rest/v1/lead_idempotency_requests' + query, {
      ...options,
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: 'Bearer ' + this.serviceRoleKey,
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    const body = await response.text();
    if (!response.ok) {
      const error = new Error('Supabase idempotency request failed (' + response.status + '): ' + body.slice(0, 300));
      error.status = response.status;
      throw error;
    }
    return body ? JSON.parse(body) : [];
  }

  async begin(key, requestHash) {
    const inserted = await this.request('?on_conflict=idempotency_key', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ idempotency_key: key, request_hash: requestHash, status: 'PROCESSING' })
    });
    if (inserted.length) return { state: 'NEW' };

    const rows = await this.request('?select=idempotency_key,request_hash,status,response& idempotency_key=eq.' + encodeURIComponent(key));
    const existing = rows[0];
    if (!existing) throw new Error('Unable to confirm idempotency reservation.');
    if (existing.request_hash !== requestHash) return { state: 'CONFLICT' };
    if (existing.status === 'COMPLETED') return { state: 'REPLAY', response: existing.response };
    return { state: 'PROCESSING' };
  }

  async complete(key, response) {
    await this.request('?idempotency_key=eq.' + encodeURIComponent(key), {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'COMPLETED', response, completed_at: new Date().toISOString() })
    });
  }
}

module.exports = { LeadIdempotencyStore };
