'use strict';

function createPublicBuyerIntakeCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function submitIntake({ user, buyer, consent, lead, crmEvent, auditRecord }) {
    if (!user || typeof user.id !== 'string' || !user.id.trim() ||
        typeof user.name !== 'string' || !user.name.trim() ||
        typeof user.contact !== 'string' || !/^\\d{10}$/.test(user.contact)) {
      throw new TypeError('A valid buyer user record is required.');
    }
    if (!buyer || typeof buyer.buyerId !== 'string' || !buyer.buyerId.trim()) {
      throw new TypeError('A buyer profile with buyerId is required.');
    }
    if (!consent || typeof consent.id !== 'string' || !consent.id.trim() ||
        consent.userId !== user.id || consent.granted !== true ||
        consent.purpose !== 'PROPERTY_MATCHING_AND_CALLBACK') {
      throw new TypeError('A matching public buyer consent record is required.');
    }
    if (!lead || typeof lead.leadId !== 'string' || !lead.leadId.trim() ||
        lead.crmUserId !== user.id || lead.buyerId !== buyer.buyerId ||
        lead.consentId !== consent.id || lead.consentGrantedAt !== consent.grantedAt ||
        lead.source !== 'PROPVEDA_PUBLIC_FORM' || lead.status !== 'NEW') {
      throw new TypeError('A matching public buyer lead record is required.');
    }
    if (!crmEvent || typeof crmEvent.id !== 'string' || !crmEvent.id.trim() ||
        crmEvent.type !== 'QUALIFIED_BUYER_LEAD_RECEIVED' || crmEvent.entityId !== lead.leadId ||
        !crmEvent.payload || crmEvent.payload.crmUserId !== user.id ||
        crmEvent.payload.buyerId !== buyer.buyerId) {
      throw new TypeError('A matching qualified buyer CRM event is required.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'PUBLIC_BUYER_LEAD_RECEIVED' || auditRecord.entityId !== lead.leadId ||
        !auditRecord.details || auditRecord.details.crmUserId !== user.id ||
        auditRecord.details.buyerId !== buyer.buyerId ||
        auditRecord.details.consentId !== consent.id) {
      throw new TypeError('A matching public buyer audit record is required.');
    }

    return transactionRunner.run(
      ['users', 'buyers', 'consents', 'lead_submissions', 'crm_events', 'audit'],
      snapshot => {
        const phone = user.contact.replace(/\\D/g, '').slice(-10);
        const existing = snapshot.users.find(row =>
          row && String(row.contact || '').replace(/\\D/g, '').slice(-10) === phone);
        const savedUser = existing
          ? { ...existing, name: user.name, email: user.email || existing.email || '',
              purpose: user.purpose, budget: user.budget, areas: user.areas,
              updatedAt: user.updatedAt }
          : { ...user };
        if (snapshot.buyers.some(row => row && row.buyerId === buyer.buyerId)) {
          const error = new Error('Buyer profile already exists.'); error.status = 409; throw error;
        }
        if (snapshot.consents.some(row => row && row.id === consent.id)) {
          const error = new Error('Consent record already exists.'); error.status = 409; throw error;
        }
        if (snapshot.lead_submissions.some(row => row && row.leadId === lead.leadId)) {
          const error = new Error('Buyer lead already exists.'); error.status = 409; throw error;
        }
        if (snapshot.crm_events.some(row => row && row.id === crmEvent.id) ||
            snapshot.audit.some(row => row && row.id === auditRecord.id)) {
          const error = new Error('CRM event or audit record already exists.'); error.status = 409; throw error;
        }
        const finalConsent = { ...consent, userId: savedUser.id };
        const finalLead = { ...lead, crmUserId: savedUser.id };
        const finalEvent = { ...crmEvent, payload: { ...crmEvent.payload, crmUserId: savedUser.id } };
        const finalAudit = { ...auditRecord, details: { ...auditRecord.details, crmUserId: savedUser.id } };
        return {
          users: existing
            ? snapshot.users.map(row => row && row.id === existing.id ? savedUser : row)
            : [...snapshot.users, savedUser].slice(-5000),
          buyers: [...snapshot.buyers, { ...buyer, source: 'PUBLIC_BUYER_INTAKE' }].slice(-500),
          consents: [...snapshot.consents, finalConsent].slice(-5000),
          lead_submissions: [...snapshot.lead_submissions, finalLead].slice(-2000),
          crm_events: [...snapshot.crm_events, finalEvent].slice(-1000),
          audit: [...snapshot.audit, finalAudit].slice(-500)
        };
      }
    );
  }

  return Object.freeze({ submitIntake });
}

module.exports = { createPublicBuyerIntakeCommandService };
