'use strict';

const ALLOWED_TYPES = new Set(['SEARCH', 'VIEW', 'SAVE', 'COMPARE', 'ENQUIRY', 'CONSULTATION']);

function createBuyerActivityCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function recordActivity({ buyerId, activity, auditRecord }) {
    if (typeof buyerId !== 'string' || !buyerId.trim()) {
      throw new TypeError('A buyer ID is required.');
    }
    if (!activity || typeof activity.activityId !== 'string' || !activity.activityId.trim() ||
        activity.buyerId !== buyerId || !ALLOWED_TYPES.has(activity.type)) {
      throw new TypeError('A valid activity record matching the buyer is required.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'BUYER_ACTIVITY_RECORDED' || auditRecord.entityId !== buyerId) {
      throw new TypeError('A matching BUYER_ACTIVITY_RECORDED audit record is required.');
    }

    return transactionRunner.run(['buyers', 'buyer_activity', 'audit'], snapshot => {
      const buyerExists = snapshot.buyers.some(row => row && row.buyerId === buyerId);
      if (!buyerExists) {
        const error = new Error('Buyer not found.');
        error.status = 404;
        throw error;
      }
      return {
        buyer_activity: [...snapshot.buyer_activity, activity].slice(-5000),
        audit: [...snapshot.audit, auditRecord].slice(-500)
      };
    });
  }

  return Object.freeze({ recordActivity });
}

module.exports = { createBuyerActivityCommandService, ALLOWED_TYPES };
