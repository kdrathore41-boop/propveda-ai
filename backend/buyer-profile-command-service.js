'use strict';

function createBuyerProfileCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function createBuyerProfile({ buyer, auditRecord }) {
    if (!buyer || typeof buyer.buyerId !== 'string' || !buyer.buyerId.trim()) {
      throw new TypeError('A buyer profile with a buyerId is required.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'BUYER_PROFILE_CREATED' || auditRecord.entityId !== buyer.buyerId) {
      throw new TypeError('A matching BUYER_PROFILE_CREATED audit record is required.');
    }
    const createdAt = auditRecord.createdAt || new Date().toISOString();
    const normalizedBuyer = { ...buyer, createdAt, updatedAt: createdAt };
    return transactionRunner.run(['buyers', 'audit'], snapshot => {
      if (snapshot.buyers.some(row => row && row.buyerId === buyer.buyerId)) {
        const error = new Error('Buyer profile already exists.');
        error.status = 409;
        error.existingBuyerId = buyer.buyerId;
        throw error;
      }
      return {
        buyers: [...snapshot.buyers, normalizedBuyer].slice(-500),
        audit: [...snapshot.audit, auditRecord].slice(-500)
      };
    });
  }

  async function updateBuyerProfile({ buyerId, changes, auditRecord }) {
    if (typeof buyerId !== 'string' || !buyerId.trim()) {
      throw new TypeError('A buyer ID is required.');
    }
    if (!changes || typeof changes !== 'object' || Array.isArray(changes) ||
        typeof changes.buyerId !== 'string' || changes.buyerId !== buyerId) {
      throw new TypeError('A normalized buyer profile matching buyerId is required.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'BUYER_PROFILE_UPDATED' || auditRecord.entityId !== buyerId) {
      throw new TypeError('A matching BUYER_PROFILE_UPDATED audit record is required.');
    }
    return transactionRunner.run(['buyers', 'audit'], snapshot => {
      const index = snapshot.buyers.findIndex(row => row && row.buyerId === buyerId);
      if (index < 0) {
        const error = new Error('Buyer not found.');
        error.status = 404;
        throw error;
      }
      const current = snapshot.buyers[index];
      const updated = {
        ...changes,
        buyerId,
        createdAt: current.createdAt,
        updatedAt: auditRecord.createdAt || new Date().toISOString()
      };
      const buyers = snapshot.buyers.slice();
      buyers[index] = updated;
      return {
        buyers,
        audit: [...snapshot.audit, auditRecord].slice(-500)
      };
    });
  }

  return Object.freeze({ createBuyerProfile, updateBuyerProfile });
}

module.exports = { createBuyerProfileCommandService };
