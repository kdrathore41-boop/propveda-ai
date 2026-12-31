'use strict';

function createConsultationCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function requestConsultation({ consultation, crmEvent, auditRecord }) {
    if (!consultation || typeof consultation.id !== 'string' || !consultation.id.trim() ||
        typeof consultation.userId !== 'string' || !consultation.userId.trim() ||
        typeof consultation.propertyId !== 'string' || !consultation.propertyId.trim() ||
        consultation.status !== 'REQUESTED') {
      throw new TypeError('A valid requested consultation record is required.');
    }
    if (!crmEvent || typeof crmEvent.id !== 'string' || !crmEvent.id.trim() ||
        crmEvent.type !== 'CONSULTATION_REQUESTED' || crmEvent.entityId !== consultation.id ||
        !crmEvent.payload || crmEvent.payload.userId !== consultation.userId ||
        crmEvent.payload.propertyId !== consultation.propertyId) {
      throw new TypeError('A matching CONSULTATION_REQUESTED CRM event is required.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'CONSULTATION_REQUESTED' || auditRecord.entityId !== consultation.id ||
        !auditRecord.details || auditRecord.details.userId !== consultation.userId ||
        auditRecord.details.propertyId !== consultation.propertyId) {
      throw new TypeError('A matching CONSULTATION_REQUESTED audit record is required.');
    }

    return transactionRunner.run(
      ['users', 'properties', 'consultations', 'crm_events', 'audit'],
      snapshot => {
        if (!snapshot.users.some(row => row && row.id === consultation.userId)) {
          const error = new Error('User not found.');
          error.status = 404;
          throw error;
        }
        if (!snapshot.properties.some(row => row && row.id === consultation.propertyId)) {
          const error = new Error('Property not found.');
          error.status = 404;
          throw error;
        }
        if (snapshot.consultations.some(row => row && row.id === consultation.id)) {
          const error = new Error('Consultation already exists.');
          error.status = 409;
          throw error;
        }
        return {
          consultations: [...snapshot.consultations, consultation].slice(-2000),
          crm_events: [...snapshot.crm_events, crmEvent].slice(-1000),
          audit: [...snapshot.audit, auditRecord].slice(-1000)
        };
      }
    );
  }

  return Object.freeze({ requestConsultation });
}

module.exports = { createConsultationCommandService };
