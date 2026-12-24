
'use strict';

const express = require('express');

const {
  listLegalSources,
  listLegalActs,
  listLegalInstruments,
  getLegalOverview
} = require('./legal-intelligence');

const router = express.Router();

// Legal Intelligence overview
router.get('/overview', (req, res) => {
  res.json(getLegalOverview());
});

// Official legal source registry
router.get('/sources', (req, res) => {
  const sources = listLegalSources();

  res.json({
    count: sources.length,
    sources
  });
});

// Related rules, amendment acts and statutory provisions (kept separate from the main act catalog)
router.get('/instruments', (req, res) => {
  const jurisdiction =
    typeof req.query.jurisdiction === 'string'
      ? req.query.jurisdiction
      : undefined;
  const instruments = listLegalInstruments(jurisdiction);
  res.json({
    count: instruments.length,
    jurisdiction: jurisdiction || 'ALL',
    instruments
  });
});

// Central and state law catalog
router.get('/acts', (req, res) => {
  const jurisdiction =
    typeof req.query.jurisdiction === 'string'
      ? req.query.jurisdiction
      : undefined;

  const acts = listLegalActs(jurisdiction);

  res.json({
    count: acts.length,
    jurisdiction: jurisdiction || 'ALL',
    acts
  });
});

module.exports = router;
