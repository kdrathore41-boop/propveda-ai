'use strict';

function createCrmContactCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function createOrUpdateContact({ user, crmEvent, auditRecord }) {
    if (!user || typeof user.id !== 'string' || !user.id.trim() ||
        typeof user.name !== 'string' || !user.name.trim() ||
        typeof user.contact !== 'string' || !user.contact.trim()) {
      throw new TypeError('A CRM contact with id, name, and contact is required.');
    }
    if (!crmEvent || typeof crmEvent.id !== 'string' || !crmEvent.id.trim() ||
        crmEvent.entityId !== user.id ||
        !['CONTACT_CREATED', 'CONTACT_UPDATED'].includes(crmEvent.type)) {
      throw new TypeError('A matching CONTACT_CREATED or CONTACT_UPDATED CRM event is required.');
    }

    if (crmEvent.type === 'CONTACT_CREATED' &&
        (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
         auditRecord.action !== 'CRM_CONTACT_CREATED' || auditRecord.entityId !== user.id)) {
      throw new TypeError('A matching CRM_CONTACT_CREATED audit record is required.');
    }
    if (crmEvent.type === 'CONTACT_UPDATED' && auditRecord !== undefined) {
      throw new TypeError('Contact updates must not add an audit record under the existing route contract.');
    }

    const now = crmEvent.createdAt || new Date().toISOString();
    return transactionRunner.run(
      crmEvent.type === 'CONTACT_CREATED' ? ['users', 'crm_events', 'audit'] : ['users', 'crm_events'],
      snapshot => {
        const existingIndex = snapshot.users.findIndex(row => row && row.contact === user.contact);
        const users = snapshot.users.slice();
        let result;
        let event;

        if (existingIndex >= 0) {
          const existing = users[existingIndex];
          result = { ...existing, name: user.name, updatedAt: now };
          users[existingIndex] = result;
          event = { ...crmEvent, type: 'CONTACT_UPDATED', entityId: existing.id,
            payload: { ...(crmEvent.payload || {}), contact: existing.contact } };
        } else {
          if (crmEvent.type !== 'CONTACT_CREATED') {
            const error = new Error('Contact not found for update.');
            error.status = 404;
            throw error;
          }
          result = { ...user, createdAt: user.createdAt || now, updatedAt: now };
          users.push(result);
          event = { ...crmEvent, entityId: result.id,
            payload: { ...(crmEvent.payload || {}), contact: result.contact } };
        }

        const resultCollections = {
          users: users.slice(-1000),
          crm_events: [...snapshot.crm_events, event].slice(-1000)
        };
        if (event.type === 'CONTACT_CREATED') {
          resultCollections.audit = [...snapshot.audit, auditRecord].slice(-1000);
        }
        return resultCollections;
      }
    );
  }

  return Object.freeze({ createOrUpdateContact });
}

module.exports = { createCrmContactCommandService };
