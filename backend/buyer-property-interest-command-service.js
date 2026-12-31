'use strict';

const ALLOWED_INTERESTS = new Set(['VIEWED', 'SAVED', 'SHORTLISTED', 'COMPARED', 'ENQUIRED']);

function createBuyerPropertyInterestCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function recordInterest({ interest, crmEvent }) {
    if (!interest || typeof interest.id !== 'string' || !interest.id.trim() ||
        typeof interest.userId !== 'string' || !interest.userId.trim() ||
        typeof interest.propertyId !== 'string' || !interest.propertyId.trim() ||
        !ALLOWED_INTERESTS.has(interest.interest)) {
      throw new TypeError('A valid buyer-property interest record is required.');
    }
    if (!crmEvent || typeof crmEvent.id !== 'string' || !crmEvent.id.trim() ||
        crmEvent.type !== 'PROPERTY_INTEREST' || crmEvent.entityId !== interest.userId ||
        !crmEvent.payload || crmEvent.payload.propertyId !== interest.propertyId ||
        crmEvent.payload.interest !== interest.interest) {
      throw new TypeError('A matching PROPERTY_INTEREST CRM event is required.');
    }

    return transactionRunner.run(
      ['users', 'properties', 'user_property_interest', 'crm_events'],
      snapshot => {
        if (!snapshot.users.some(row => row && row.id === interest.userId)) {
          const error = new Error('User not found.');
          error.status = 404;
          throw error;
        }
        if (!snapshot.properties.some(row => row &&
            (row.id === interest.propertyId || row.propertyId === interest.propertyId))) {
          const error = new Error('Property not found.');
          error.status = 404;
          throw error;
        }
        if (snapshot.user_property_interest.some(row => row && row.id === interest.id)) {
          const error = new Error('Interest record already exists.');
          error.status = 409;
          throw error;
        }
        return {
          user_property_interest: [...snapshot.user_property_interest, interest].slice(-5000),
          crm_events: [...snapshot.crm_events, crmEvent].slice(-1000)
        };
      }
    );
  }

  return Object.freeze({ recordInterest });
}

module.exports = { createBuyerPropertyInterestCommandService };
