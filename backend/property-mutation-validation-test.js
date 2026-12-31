'use strict';

const assert = require('assert');
const { normalizePropertyPatch } = require('./property-mutation-validation');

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
console.log('Property mutation validation tests: PASS');
