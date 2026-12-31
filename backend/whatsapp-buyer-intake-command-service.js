'use strict';

function createWhatsAppBuyerIntakeCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function persistCompletedIntake({ senderId, user, buyer, consent, lead, crmEvent, auditRecord }) {
    const digits = String(senderId || '').replace(/\\D/g, '');
    const phone = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
    if (!/^\\d{10}$/.test(phone) || !user || user.contact !== phone ||
        typeof user.id !== 'string' || !user.id.trim() ||
        typeof user.name !== 'string' || !user.name.trim()) {
      throw new TypeError('A valid WhatsApp sender and matching buyer user are required.');
    }
    if (!buyer || typeof buyer.buyerId !== 'string' || !buyer.buyerId.trim() || buyer.name !== user.name) {
      throw new TypeError('A valid buyer profile is required.');
    }
    if (!consent || typeof consent.id !== 'string' || !consent.id.trim() || consent.userId !== user.id || consent.channel !== 'WHATSAPP' ||
        consent.granted !== true || consent.withdrawnAt ||
        consent.evidence?.senderId !== senderId ||
        consent.purpose !== 'PROPERTY_MATCHING_AND_CALLBACK') {
      throw new TypeError('Explicit, sender-linked WhatsApp consent is required.');
    }
    if (!lead || typeof lead.leadId !== 'string' || !lead.leadId.trim() || lead.leadId !== crmEvent?.entityId || lead.crmUserId !== user.id ||
        lead.buyerId !== buyer.buyerId || lead.consentId !== consent.id ||
        lead.source !== 'PROPVEDA_WHATSAPP' || lead.status !== 'NEW' ||
        lead.phone !== phone || lead.consentGrantedAt !== consent.grantedAt) {
      throw new TypeError('A matching WhatsApp lead record is required.');
    }
    if (typeof crmEvent.id !== 'string' || !crmEvent.id.trim() || typeof auditRecord?.id !== 'string' || !auditRecord.id.trim() ||
        crmEvent.type !== 'QUALIFIED_BUYER_LEAD_RECEIVED' ||
        crmEvent.payload?.crmUserId !== user.id || crmEvent.payload?.buyerId !== buyer.buyerId ||
        auditRecord?.action !== 'WHATSAPP_BUYER_LEAD_RECEIVED' ||
        auditRecord.entityId !== lead.leadId ||
        auditRecord.details?.consentId !== consent.id ||
        auditRecord.details?.crmUserId !== user.id) {
      throw new TypeError('Matching CRM and audit records are required.');
    }

    return transactionRunner.run(
      ['users', 'buyers', 'consents', 'lead_submissions', 'crm_events', 'audit'],
      snapshot => {
        const existing = snapshot.users.find(row =>
          row && String(row.contact || '').replace(/\\D/g, '').slice(-10) === phone);
        const savedUser = existing
          ? { ...existing, name: user.name, purpose: user.purpose, budget: user.budget,
              areas: user.areas, updatedAt: user.updatedAt }
          : { ...user };
        if (snapshot.lead_submissions.some(row => row?.leadId === lead.leadId) ||
            snapshot.buyers.some(row => row?.buyerId === buyer.buyerId) ||
            snapshot.consents.some(row => row?.id === consent.id) ||
            snapshot.crm_events.some(row => row?.id === crmEvent.id) ||
            snapshot.audit.some(row => row?.id === auditRecord.id)) {
          const error = new Error('WhatsApp intake record already exists.');
          error.status = 409;
          throw error;
        }
        const finalConsent = { ...consent, userId: savedUser.id };
        const finalLead = { ...lead, crmUserId: savedUser.id };
        const finalEvent = { ...crmEvent, payload: { ...crmEvent.payload, crmUserId: savedUser.id } };
        const finalAudit = { ...auditRecord, details: { ...auditRecord.details, crmUserId: savedUser.id } };
        return {
          users: existing ? snapshot.users.map(row => row?.id === existing.id ? savedUser : row) : [...snapshot.users, savedUser].slice(-5000),
          buyers: [...snapshot.buyers, { ...buyer, source: 'WHATSAPP_CONSENT_INTAKE' }].slice(-500),
          consents: [...snapshot.consents, finalConsent].slice(-5000),
          lead_submissions: [...snapshot.lead_submissions, finalLead].slice(-2000),
          crm_events: [...snapshot.crm_events, finalEvent].slice(-1000),
          audit: [...snapshot.audit, finalAudit].slice(-500)
        };
      }
    );
  }

  return Object.freeze({ persistCompletedIntake });
}

module.exports = { createWhatsAppBuyerIntakeCommandService };
