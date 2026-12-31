'use strict';

function createConsentCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function grantConsent({ consent, crmEvent, auditRecord }) {
    if (!consent || typeof consent.id !== 'string' || !consent.id.trim() ||
        typeof consent.userId !== 'string' || !consent.userId.trim() ||
        typeof consent.purpose !== 'string' || !consent.purpose.trim() ||
        consent.granted !== true) {
      throw new TypeError('A valid granted consent record is required.');
    }
    if (!crmEvent || typeof crmEvent.id !== 'string' || !crmEvent.id.trim() ||
        crmEvent.type !== 'CONSENT_GRANTED' || crmEvent.entityId !== consent.userId) {
      throw new TypeError('A matching CONSENT_GRANTED CRM event is required.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'CONSENT_GRANTED' || auditRecord.entityId !== consent.userId) {
      throw new TypeError('A matching CONSENT_GRANTED audit record is required.');
    }

    return transactionRunner.run(['users', 'consents', 'crm_events', 'audit'], snapshot => {
      if (!snapshot.users.some(user => user && user.id === consent.userId)) {
        const error = new Error('User not found.');
        error.status = 404;
        throw error;
      }
      if (snapshot.consents.some(row => row && row.id === consent.id)) {
        const error = new Error('Consent already exists.');
        error.status = 409;
        throw error;
      }
      return {
        consents: [...snapshot.consents, consent].slice(-5000),
        crm_events: [...snapshot.crm_events, crmEvent].slice(-1000),
        audit: [...snapshot.audit, auditRecord].slice(-1000)
      };
    });
  }

  async function withdrawConsent({ consentId, withdrawnAt, crmEvent, auditRecord }) {
    if (typeof consentId !== 'string' || !consentId.trim()) {
      throw new TypeError('A consent ID is required.');
    }
    if (!crmEvent || typeof crmEvent.id !== 'string' || !crmEvent.id.trim() ||
        crmEvent.type !== 'CONSENT_WITHDRAWN') {
      throw new TypeError('A CONSENT_WITHDRAWN CRM event is required.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'CONSENT_WITHDRAWN') {
      throw new TypeError('A CONSENT_WITHDRAWN audit record is required.');
    }

    return transactionRunner.run(['consents', 'crm_events', 'audit'], snapshot => {
      const index = snapshot.consents.findIndex(row => row && row.id === consentId);
      if (index < 0) {
        const error = new Error('Consent not found.');
        error.status = 404;
        throw error;
      }
      const current = snapshot.consents[index];
      if (crmEvent.entityId !== current.userId || auditRecord.entityId !== current.userId) {
        throw new TypeError('Consent withdrawal events must match the consent owner.');
      }
      const updated = { ...current, withdrawnAt: withdrawnAt || new Date().toISOString() };
      const consents = snapshot.consents.slice();
      consents[index] = updated;
      return {
        consents,
        crm_events: [...snapshot.crm_events, crmEvent].slice(-1000),
        audit: [...snapshot.audit, auditRecord].slice(-1000)
      };
    });
  }

  return Object.freeze({ grantConsent, withdrawConsent });
}

module.exports = { createConsentCommandService };
