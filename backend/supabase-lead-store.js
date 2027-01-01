'use strict';

class SupabaseLeadStore {
  constructor({ url = process.env.SUPABASE_URL, serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY, fetchImpl = global.fetch } = {}) {
    this.url = String(url || '').replace(/\/+$/, '');
    this.serviceRoleKey = String(serviceRoleKey || '');
    this.fetchImpl = fetchImpl;
  }

  get configured() {
    return Boolean(this.url && this.serviceRoleKey);
  }

  get partiallyConfigured() {
    return Boolean(this.url) !== Boolean(this.serviceRoleKey);
  }

  async request(tablePath, options = {}) {
    if (!this.configured) throw new Error('Supabase is not configured.');
    if (typeof this.fetchImpl !== 'function') throw new Error('Node.js fetch is unavailable; use Node 18 or newer.');
    const headers = {
      apikey: this.serviceRoleKey,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };
    // New Supabase secret API keys are opaque keys, not JWTs. They must
    // be sent only as apikey; legacy service_role JWTs still use Bearer.
    if (this.serviceRoleKey.startsWith('sb_secret_')) {
      delete headers.Authorization;
    } else if (!headers.Authorization) {
      headers.Authorization = 'Bearer ' + this.serviceRoleKey;
    }
    const response = await this.fetchImpl(this.url + '/rest/v1/' + tablePath, {
      ...options,
      headers
    });
    const body = await response.text();
    if (!response.ok) {
      const error = new Error('Supabase request failed (' + response.status + '): ' + body.slice(0, 500));
      error.status = response.status;
      throw error;
    }
    return body ? JSON.parse(body) : null;
  }

  async listLeads() {
    const rows = await this.request('lead_submissions?select=payload&order=created_at.desc');
    return rows.map(row => row.payload);
  }

  async getLead(leadId) {
    const rows = await this.request('lead_submissions?select=payload&lead_id=eq.' + encodeURIComponent(leadId) + '&limit=1');
    return rows.length ? rows[0].payload : null;
  }

  async saveLead(lead) {
    await this.request('lead_submissions?on_conflict=lead_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        lead_id: lead.leadId,
        payload: lead,
        created_at: lead.createdAt,
        updated_at: lead.updatedAt || new Date().toISOString()
      })
    });
    return lead;
  }

  async listVisits(leadId) {
    const filter = leadId ? '&lead_id=eq.' + encodeURIComponent(leadId) : '';
    const rows = await this.request('site_visits?select=*&order=scheduled_at.asc' + filter);
    return rows.map(row => ({
      visitId: row.visit_id, leadId: row.lead_id, project: row.project,
      scheduledAt: row.scheduled_at, status: row.status,
      previousLeadStatus: row.previous_lead_status, assignedTo: row.assigned_to,
      notes: row.notes, feedback: row.feedback, requestKey: row.request_key || null,
      createdAt: row.created_at, updatedAt: row.updated_at
    }));
  }

  async getVisit(visitId) {
    const rows = await this.request('site_visits?select=*&visit_id=eq.' + encodeURIComponent(visitId) + '&limit=1');
    if (!rows.length) return null;
    const row = rows[0];
    return {
      visitId: row.visit_id, leadId: row.lead_id, project: row.project,
      scheduledAt: row.scheduled_at, status: row.status,
      previousLeadStatus: row.previous_lead_status, assignedTo: row.assigned_to,
      notes: row.notes, feedback: row.feedback, requestKey: row.request_key || null,
      createdAt: row.created_at, updatedAt: row.updated_at
    };
  }

  async saveVisit(visit) {
    await this.request('site_visits?on_conflict=visit_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        visit_id: visit.visitId, lead_id: visit.leadId, project: visit.project,
        scheduled_at: visit.scheduledAt, status: visit.status,
        previous_lead_status: visit.previousLeadStatus || 'QUALIFIED',
        assigned_to: visit.assignedTo || '', notes: visit.notes || '',
        feedback: visit.feedback || '', request_key: visit.requestKey || null,
        created_at: visit.createdAt,
        updated_at: visit.updatedAt || new Date().toISOString()
      })
    });
    return visit;
  }


  async manageSiteVisit({ action, leadId, visitId = null, visit = null, patch = null, requestKey = null }) {
    const result = await this.request('rpc/manage_site_visit', {
      method: 'POST',
      body: JSON.stringify({
        p_action: action,
        p_lead_id: leadId,
        p_visit_id: visitId,
        p_visit: visit,
        p_patch: patch,
        p_request_key: requestKey
      })
    });
    return Array.isArray(result) ? result[0] : result;
  }

  async getWhatsAppLeadIntake(senderId) {
    const rows = await this.request('whatsapp_lead_intakes?select=*&sender_id=eq.' + encodeURIComponent(senderId) + '&limit=1');
    if (!rows.length) return null;
    const row = rows[0];
    return {
      senderId: row.sender_id, state: row.state, consentGrantedAt: row.consent_granted_at, consentPromptSentAt: row.consent_prompt_sent_at,
      consentText: row.consent_text, name: row.name, purpose: row.purpose,
      budgetMax: row.budget_max == null ? null : Number(row.budget_max),
      location: row.location, preferredProject: row.preferred_project,
      timeline: row.timeline, siteVisit: row.site_visit,
      propertyTypes: row.property_types || ['PLOT'], leadId: row.lead_id,
      leadPersisted: Boolean(row.lead_persisted), lastMessageId: row.last_message_id,
      lastMessageAt: row.last_message_at, createdAt: row.created_at, updatedAt: row.updated_at
    };
  }

  async saveWhatsAppLeadIntake(intake) {
    await this.request('whatsapp_lead_intakes?on_conflict=sender_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        sender_id: intake.senderId, state: intake.state,
        consent_granted_at: intake.consentGrantedAt || null, consent_prompt_sent_at: intake.consentPromptSentAt || null, consent_text: intake.consentText || null,
        name: intake.name || null, purpose: intake.purpose || null,
        budget_max: intake.budgetMax == null ? null : intake.budgetMax,
        location: intake.location || null, preferred_project: intake.preferredProject || null,
        timeline: intake.timeline || null, site_visit: intake.siteVisit || null,
        property_types: intake.propertyTypes || ['PLOT'], lead_id: intake.leadId || null,
        lead_persisted: Boolean(intake.leadPersisted), last_message_id: intake.lastMessageId || null,
        last_message_at: intake.lastMessageAt || null,
        created_at: intake.createdAt || new Date().toISOString(),
        updated_at: intake.updatedAt || new Date().toISOString()
      })
    });
    return intake;
  }

  async saveWhatsAppEvents(events) {
    if (!Array.isArray(events) || events.length === 0) return 0;
    const rows = events.map(event => ({
      dedupe_key: event.dedupeKey,
      event_type: event.eventType,
      waba_id: event.wabaId || null,
      phone_number_id: event.phoneNumberId || null,
      sender_id: event.from || null,
      recipient_id: event.recipientId || null,
      message_id: event.messageId || event.statusId || null,
      message_status: event.status || null,
      event_timestamp: event.timestamp ? new Date(Number(event.timestamp) * 1000).toISOString() : null,
      payload: event,
      received_at: event.receivedAt || new Date().toISOString()
    }));
    const inserted = await this.request('whatsapp_webhook_events?on_conflict=dedupe_key', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify(rows)
    });
    // PostgREST returns only rows actually inserted when duplicates are ignored.
    return Array.isArray(inserted) ? inserted.map(row => row.dedupe_key).filter(Boolean) : [];
  }

  async listAllRows(tablePath, pageSize = 500) {
    const rows = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = await this.request(tablePath + (tablePath.includes('?') ? '&' : '?') + 'limit=' + pageSize + '&offset=' + offset);
      if (!Array.isArray(page)) throw new Error('Supabase paginated read returned an invalid response.');
      rows.push(...page);
      if (page.length < pageSize) return rows;
    }
  }

  async importLegacyIfEmpty(leads, visits) {
    // A durable marker prevents old local JSON from being re-imported after
    // an operator intentionally removes records from Supabase. The marker is
    // written only after every record has imported successfully.
    const markerRows = await this.request('legacy_import_state?select=source&source=eq.local_json_leads_visits&limit=1');
    if (markerRows.length) return { imported: false, leads: 0, visits: 0, reason: 'already_imported' };

    // Import missing records individually. If startup is interrupted before
    // the marker write, the next startup resumes from durable row identities.
    const [existingLeadRows, existingVisitRows] = await Promise.all([
      this.listAllRows('lead_submissions?select=lead_id'),
      this.listAllRows('site_visits?select=visit_id,request_key')
    ]);
    const existingLeadIds = new Set(existingLeadRows.map(row => row.lead_id));
    const existingVisitIds = new Set(existingVisitRows.map(row => row.visit_id));
    const existingRequestKeys = new Map(
      existingVisitRows.filter(row => row.request_key).map(row => [row.request_key, row.visit_id])
    );
    let importedLeads = 0;
    let importedVisits = 0;

    for (const lead of leads || []) {
      if (!lead || !lead.leadId || existingLeadIds.has(lead.leadId)) continue;
      await this.request('lead_submissions?on_conflict=lead_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify({
          lead_id: lead.leadId,
          payload: lead,
          created_at: lead.createdAt,
          updated_at: lead.updatedAt || new Date().toISOString()
        })
      });
      existingLeadIds.add(lead.leadId);
      importedLeads++;
    }

    for (const visit of visits || []) {
      if (!visit || !visit.visitId || existingVisitIds.has(visit.visitId)) continue;
      const requestKey = visit.requestKey || null;
      if (requestKey && existingRequestKeys.has(requestKey)) {
        throw new Error('Legacy site visit request key is already assigned to a different visit; resolve the duplicate before import.');
      }
      await this.request('site_visits?on_conflict=visit_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify({
          visit_id: visit.visitId, lead_id: visit.leadId, project: visit.project,
          scheduled_at: visit.scheduledAt, status: visit.status,
          previous_lead_status: visit.previousLeadStatus || 'QUALIFIED',
          assigned_to: visit.assignedTo || '', notes: visit.notes || '',
          feedback: visit.feedback || '', request_key: requestKey,
          created_at: visit.createdAt,
          updated_at: visit.updatedAt || new Date().toISOString()
        })
      });
      existingVisitIds.add(visit.visitId);
      if (requestKey) existingRequestKeys.set(requestKey, visit.visitId);
      importedVisits++;
    }

    // Do not mark an entirely empty first boot complete: legacy JSON may be
    // mounted/populated on a later restart. Existing durable rows, however,
    // are enough to establish that this source has already been reconciled.
    if (existingLeadIds.size || existingVisitIds.size || (leads || []).length || (visits || []).length) {
      await this.request('legacy_import_state?on_conflict=source', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify({ source: 'local_json_leads_visits', completed_at: new Date().toISOString() })
      });
    }

    return {
      imported: Boolean(importedLeads || importedVisits),
      leads: importedLeads,
      visits: importedVisits,
      reason: importedLeads || importedVisits ? 'missing_records_imported' : 'already_imported'
    };
  }
}

module.exports = { SupabaseLeadStore };
