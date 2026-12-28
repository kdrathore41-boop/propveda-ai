'use strict';

const express = require('express');
const { verifyReviewerKeyRevocation } = require('./reviewer-key-revocation');

function createReviewerKeyAdminRouter({ keyStore } = {}) {
  if (!keyStore || typeof keyStore.listReviewerKeys !== 'function' ||
      typeof keyStore.revokeReviewerKey !== 'function') {
    throw new TypeError('A reviewer key store is required.');
  }
  const router = express.Router();

  router.post('/:reviewerId/:keyId/revoke', async (req, res) => {
    try {
      const reviewerId = String(req.params.reviewerId || '');
      const keyId = String(req.params.keyId || '');
      const body = req.body || {};
      if (!reviewerId || !keyId) return res.status(400).json({ error: 'Target reviewer and key are required.' });

      const keys = await keyStore.listReviewerKeys();
      if (!verifyReviewerKeyRevocation({
        ...body,
        targetReviewerId: reviewerId,
        targetKeyId: keyId
      }, keys)) {
        return res.status(401).json({ error: 'A valid, current Ed25519 key-revocation authorization is required.' });
      }

      const result = await keyStore.revokeReviewerKey({
        reviewerId,
        keyId,
        revokedBy: body.actorReviewerId,
        actorKeyId: body.actorKeyId,
        reason: body.reason,
        eventId: body.eventId
      });
      return res.status(200).json({
        status: result.status,
        eventId: result.event_id,
        reviewerId: result.reviewer_id,
        keyId: result.key_id,
        revokedAt: result.revoked_at
      });
    } catch (error) {
      const status = error.status === 409 ? 409 : error.status === 404 ? 404 : 503;
      return res.status(status).json({ error: status === 503 ? 'Reviewer key revocation is unavailable.' : error.message });
    }
  });

  return router;
}

module.exports = { createReviewerKeyAdminRouter };
