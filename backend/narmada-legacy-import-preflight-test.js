'use strict';

const assert = require('assert');
const { COLLECTIONS } = require('./supabase-narmada-collection-store');
const { buildLegacyImportManifest } = require('./narmada-legacy-import-preflight');

const input = Object.fromEntries(COLLECTIONS.map(name => [name, []]));
input.properties = [{ id: 'p1', name: 'Example' }];
input.evidence = [{ id: 'e1', propertyId: 'p1' }, { id: 'e2', propertyId: 'p1' }];
const first = buildLegacyImportManifest(input);
const second = buildLegacyImportManifest(input);
assert.strictEqual(first.collectionCount, 20);
assert.strictEqual(first.totalRecords, 3);
assert.strictEqual(first.collections.properties.recordCount, 1);
assert.strictEqual(first.collections.evidence.recordCount, 2);
assert.strictEqual(first.collections.properties.sha256, second.collections.properties.sha256);
assert.match(first.collections.properties.sha256, /^[a-f0-9]{64}$/);
assert.ok(first.collections.properties.serializedBytes > 0);
assert.throws(() => buildLegacyImportManifest({}), error => error.missingCollections.length === 20);
assert.throws(() => buildLegacyImportManifest({ ...input, unknown: [] }), error => error.unsupportedCollections.includes('unknown'));
assert.throws(() => buildLegacyImportManifest({ ...input, properties: {} }), /JSON array/);
const circular = {}; circular.self = circular;
assert.throws(() => buildLegacyImportManifest({ ...input, properties: [circular] }), /serializable/);
assert.strictEqual(input.properties[0].name, 'Example');
console.log('Narmada legacy import preflight tests: PASS');
