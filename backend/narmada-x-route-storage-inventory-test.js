'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const expected = {
  properties: [47, 4],
  evidence: [31, 5],
  buyers: [11, 4],
  actions: [10, 2],
  users: [8, 4],
  verification_cases: [8, 3],
  documents: [9, 1],
  consents: [5, 5],
  gis: [8, 1],
  audit: [7, 1],
  reports: [7, 1],
  snapshots: [5, 1],
  lead_submissions: [4, 1],
  site_visits: [4, 1],
  buyer_activity: [3, 2],
  consultations: [3, 1],
  crm_events: [2, 1],
  user_property_interest: [2, 1],
  timeline: [1, 1],
  provenance: [1, 1]
};

const actual = Object.fromEntries(Object.keys(expected).map(name => [name, [0, 0]]));
const pattern = /\\b(read|write)\\(['"]([^'"]+)['"]/g;
let match;
while ((match = pattern.exec(source))) {
  const collection = match[2];
  if (!Object.prototype.hasOwnProperty.call(actual, collection)) continue;
  actual[collection][match[1] === 'read' ? 0 : 1] += 1;
}

for (const [collection, counts] of Object.entries(expected)) {
  assert.deepStrictEqual(
    actual[collection],
    counts,
    collection + ' storage call-site count changed; review and update the cutover inventory deliberately.'
  );
}

const totals = Object.values(actual).reduce((sum, counts) => ({
  reads: sum.reads + counts[0],
  writes: sum.writes + counts[1]
}), { reads: 0, writes: 0 });

assert.strictEqual(totals.reads, 176);
assert.strictEqual(totals.writes, 41);
console.log('Narmada X route storage inventory guard passed:', JSON.stringify(totals));
