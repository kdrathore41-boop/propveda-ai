'use strict';

const COLLECTIONS = Object.freeze([
  'properties', 'evidence', 'audit', 'documents', 'gis', 'users',
  'user_property_interest', 'reports', 'actions', 'timeline',
  'snapshots', 'provenance', 'consultations', 'verification_cases',
  'crm_events', 'consents', 'buyers', 'buyer_activity', 'lead_submissions', 'site_visits'
]);
const COLLECTION_SET = new Set(COLLECTIONS);

class SupabaseNarmadaCollectionStore {
  constructor({ url = process.env.SUPABASE_URL, serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY, fetchImpl = global.fetch } = {}) {
    this.url = String(url || '').replace(/\/+$/, '');
    this.serviceRoleKey = String(serviceRoleKey || '');
    this.fetchImpl = fetchImpl;
  }
  get configured() { return Boolean(this.url && this.serviceRoleKey); }
  get partiallyConfigured() { return Boolean(this.url) !== Boolean(this.serviceRoleKey); }
  assertReady() {
    if (!this.configured) throw new Error('Durable Narmada X collection storage is not configured.');
    if (typeof this.fetchImpl !== 'function') throw new Error('Node.js fetch is unavailable; use Node 18 or newer.');
  }
  headers(extra = {}) {
    const headers = { apikey: this.serviceRoleKey, 'Content-Type': 'application/json', ...extra };
    if (this.serviceRoleKey.startsWith('sb_secret_')) delete headers.Authorization;
    else if (!headers.Authorization) headers.Authorization = 'Bearer ' + this.serviceRoleKey;
    return headers;
  }
  async request(path, options = {}) {
    this.assertReady();
    const response = await this.fetchImpl(this.url + '/rest/v1/' + path, { ...options, headers: this.headers(options.headers || {}) });
    const body = await response.text();
    if (!response.ok) {
      const error = new Error('Supabase Narmada X storage request failed (' + response.status + '): ' + body.slice(0, 500));
      error.status = response.status;
      throw error;
    }
    return body ? JSON.parse(body) : null;
  }
  validateCollection(name) {
    if (!COLLECTION_SET.has(name)) throw new Error('Unsupported Narmada X collection: ' + String(name));
    return name;
  }
  async readCollections(names = COLLECTIONS) {
    if (!Array.isArray(names) || names.length === 0) throw new Error('At least one collection is required.');
    const unique = [...new Set(names.map(name => this.validateCollection(name)))];
    const filter = unique.map(encodeURIComponent).join(',');
    const rows = await this.request('narmada_x_collection_state?select=collection_name,records,version,updated_at&collection_name=in.(' + filter + ')');
    if (!Array.isArray(rows)) throw new Error('Supabase returned an invalid collection response.');
    const result = {};
    for (const name of unique) {
      const row = rows.find(item => item.collection_name === name);
      if (!row || !Array.isArray(row.records) || !Number.isSafeInteger(Number(row.version))) {
        throw new Error('Durable Narmada X collection is missing or malformed: ' + name);
      }
      result[name] = { records: row.records, version: Number(row.version), updatedAt: row.updated_at || null };
    }
    return result;
  }
  async readCollection(name) {
    this.validateCollection(name);
    return (await this.readCollections([name]))[name];
  }
  async commitCollections(updates, expectedVersions) {
    this.assertReady();
    if (!Array.isArray(updates) || updates.length === 0) throw new Error('At least one collection update is required.');
    if (!expectedVersions || typeof expectedVersions !== 'object' || Array.isArray(expectedVersions)) throw new Error('Expected collection versions are required.');
    const seen = new Set();
    const normalized = updates.map(update => {
      const name = this.validateCollection(update && update.collection);
      if (seen.has(name)) throw new Error('Duplicate collection update: ' + name);
      seen.add(name);
      if (!Array.isArray(update.records)) throw new Error('Collection records must be an array: ' + name);
      const version = expectedVersions[name];
      if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) throw new Error('A valid expected version is required: ' + name);
      return { collection: name, records: update.records };
    });
    const result = await this.request('rpc/narmada_x_commit_collections', {
      method: 'POST', body: JSON.stringify({ p_updates: normalized, p_expected_versions: expectedVersions })
    });
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Durable collection commit was not acknowledged with versions.');
    for (const update of normalized) {
      if (!Number.isSafeInteger(Number(result[update.collection])) || Number(result[update.collection]) !== expectedVersions[update.collection] + 1) {
        throw new Error('Durable collection commit returned an invalid version: ' + update.collection);
      }
    }
    return result;
  }
}

module.exports = { SupabaseNarmadaCollectionStore, COLLECTIONS };
