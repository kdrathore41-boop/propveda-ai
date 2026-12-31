'use strict';

const assert = require('assert');
const { normalizePropertyPatch, normalizePropertyCreate, buildLegacyEvidenceRecord } = require('./property-mutation-validation');

assert.deepStrictEqual(normalizePropertyCreate({ name: '  New Plot ', location: ' Barela ', price: null, size: '1000', id: 'client-forged', inventoryStatus: 'INACTIVE' }), {
  name: 'New Plot', location: 'Barela', district: 'Jabalpur', tehsil: '', khasra: '', project: '', developer: '', coordinates: null, size: 1000
});
assert.throws(() => normalizePropertyCreate({ location: 'Barela' }), /name and location are required/);
assert.throws(() => normalizePropertyCreate({ name: 'Plot', location: 'Barela', price: -1 }), /price must be a non-negative number/);
assert.throws(() => normalizePropertyPatch({ price: null }), /price must be a non-negative number/);
assert.deepStrictEqual(normalizePropertyPatch({
  name: '  Plot A ', type: 'plot', askingPrice: '1200', area: '1000',
  purpose: 'investment', coordinates: { lat: '23.1', lng: '79.9' }
}), {
  name: 'Plot A', propertyType: 'PLOT', price: 1200, size: 1000,
  purpose: 'INVESTMENT', coordinates: { lat: 23.1, lng: 79.9 }
});
assert.deepStrictEqual(normalizePropertyPatch({ price: '', size: '', purpose: '', coordinates: null }), {
  price: undefined, size: undefined, purpose: undefined, coordinates: null
});
assert.deepStrictEqual(normalizePropertyPatch({ propertyType: 'HOUSE', type: 'PLOT', price: 10, askingPrice: 20 }), {
  propertyType: 'HOUSE', price: 10
});
for (const body of [
  { unexpected: true }, {}, { name: '  ' }, { location: '' }, { price: null },
  { propertyType: 'CASTLE' }, { price: -1 }, { size: 'NaN' },
  { purpose: 'UNKNOWN' }, { coordinates: { lat: 91, lng: 0 } },
  { coordinates: { lat: 0, lng: 181 } }, { coordinates: {} }
]) assert.throws(() => normalizePropertyPatch(body), TypeError);

const evidence = buildLegacyEvidenceRecord({
  propertyId: 'p1',
  body: { id: 'client-forged', dimension: 'planning', observation: 'Layout available', source: 'PUBLIC_RECORD', status: 'BOGUS', confidence: 'BOGUS', closureStage: '', documentDate: '2026-12-30' },
  createId: prefix => prefix + '_server',
  now: () => '2026-12-31T00:00:00.000Z'
});
assert.deepStrictEqual(evidence, {
  id: 'ev_server', propertyId: 'p1', dimension: 'PLANNING',
  observation: 'Layout available', source: 'PUBLIC_RECORD', reference: '',
  observedAt: '2026-12-31T00:00:00.000Z', status: 'NOT_CHECKED',
  confidence: 'UNKNOWN', notes: '', documentDate: '2026-12-30',
  createdAt: '2026-12-31T00:00:00.000Z'
});
assert.throws(() => buildLegacyEvidenceRecord({ propertyId: 'p1', body: {}, createId: () => 'e1' }), /dimension, observation and source are required/);
assert.throws(() => buildLegacyEvidenceRecord({ propertyId: 'p1', body: { dimension: 'PLANNING', observation: 'x', source: 'y', closureStage: 'LOAN_REPAYMENT' }, createId: () => 'e1' }), /Invalid mortgage closure stage/);
assert.throws(() => buildLegacyEvidenceRecord({ propertyId: 'p1', body: { dimension: 'MORTGAGE_CLOSURE', observation: 'x', source: 'y', closureStage: 'BAD' }, createId: () => 'e1' }), /Invalid mortgage closure stage/);
assert.throws(() => buildLegacyEvidenceRecord({ propertyId: 'p1', body: { dimension: 'PLANNING', observation: 'x', source: 'y', documentDate: '30-12-2026' }, createId: () => 'e1' }), /YYYY-MM-DD/);

console.log('Property mutation validation tests: PASS');
