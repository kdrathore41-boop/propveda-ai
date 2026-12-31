'use strict';

const assert = require('assert');
const { COLLECTIONS } = require('./supabase-narmada-collection-store');
const { reconcileLegacyCollections } = require('./narmada-legacy-reconciliation');
const source = Object.fromEntries(COLLECTIONS.map(name => [name, []]));
source.properties = [{ id: 'p1', propertyId: 'PV-1', name: 'A' }];
source.evidence = [{ id: 'e1', propertyId: 'p1', status: 'NOT_CHECKED' }];
const target = Object.fromEntries(COLLECTIONS.map(name => [name, { records: source[name].map(row => JSON.parse(JSON.stringify(row))), version: 1 }]));
// Key order must not create a false mismatch.
target.properties.records = [{ name: 'A', propertyId: 'PV-1', id: 'p1' }];
let result = reconcileLegacyCollections(source, target);
assert.strictEqual(result.collectionCount, 20);
assert.strictEqual(result.exactCollections, 20);
assert.strictEqual(result.mismatchCollections, 0);
assert.strictEqual(result.readyForCutover, true);
assert.strictEqual(result.collections.properties.missingRecords, 0);
assert.strictEqual(result.collections.evidence.duplicateSourceIds, 0);

// Same count is not sufficient: detect one missing and one unexpected record.
target.evidence.records = [{ id: 'e2', propertyId: 'p1', status: 'NOT_CHECKED' }];
result = reconcileLegacyCollections(source, target);
assert.strictEqual(result.collections.evidence.sourceCount, 1);
assert.strictEqual(result.collections.evidence.targetCount, 1);
assert.strictEqual(result.collections.evidence.missingRecords, 1);
assert.strictEqual(result.collections.evidence.unexpectedRecords, 1);
assert.strictEqual(result.readyForCutover, false);

source.audit = [{ id: 'a1' }, { id: 'a1' }];
target.audit.records = [{ id: 'a1' }, { id: 'a1' }];
result = reconcileLegacyCollections(source, target);
assert.strictEqual(result.collections.audit.duplicateSourceIds, 1);
assert.strictEqual(result.readyForCutover, false);
assert.throws(() => reconcileLegacyCollections({}, target), error => error.missingCollections.length === 20);
assert.throws(() => reconcileLegacyCollections(source, { ...target, unsupported: { records: [] } }), error => error.unsupportedCollections.includes('unsupported'));
assert.throws(() => reconcileLegacyCollections({ ...source, reports: null }, target), /arrays/);
console.log('Narmada legacy reconciliation tests: PASS');
